import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { reconcileSuccessfulPaystackPayment } from '@/lib/billing-reconcile'
import { assertPaystackTestMode, paystackEventFingerprint, verifyPaystackWebhookSignature, verifyPaystackTransaction } from '@/lib/paystack'

export const runtime = 'nodejs'

function safeEventPayload(event: any) {
  const data = event?.data || {}
  return {
    event: event?.event || null,
    reference: data.reference || null,
    transaction_id: data.id ? String(data.id) : null,
    status: data.status || null,
    amount: data.amount || null,
    currency: data.currency || null,
    paid_at: data.paid_at || data.paidAt || null,
    channel: data.channel || null,
    customer_code: data.customer?.customer_code || null,
    customer_email: data.customer?.email || null,
    subscription_code: data.subscription_code || data.subscription?.subscription_code || null,
    plan_code: data.plan?.plan_code || data.plan_code || null,
    next_payment_date: data.next_payment_date || data.subscription?.next_payment_date || null,
  }
}

async function refreshEntitlements(admin: ReturnType<typeof createAdminClient>, vendorId: string) {
  const result = await admin.rpc('refresh_vendor_entitlements_after_billing', { target_vendor: vendorId })
  if (result.error) throw result.error
}

export async function POST(request: Request) {
  // Prevent a mistakenly installed live key from processing live webhook
  // events before the explicit Stage 5 production approval.
  try {
    assertPaystackTestMode()
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 })
  }
  const contentLength = Number(request.headers.get('content-length') || 0)
  if (contentLength > 262144) return NextResponse.json({ ok: false }, { status: 413 })

  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, 'utf8') > 262144) {
    return NextResponse.json({ ok: false }, { status: 413 })
  }
  const signature = request.headers.get('x-paystack-signature')
  if (!verifyPaystackWebhookSignature(rawBody, signature)) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  let event: any
  try { event = JSON.parse(rawBody) } catch { return NextResponse.json({ ok: false }, { status: 400 }) }
  const eventType = String(event?.event || '')
  if (!eventType) return NextResponse.json({ ok: false }, { status: 400 })

  const admin = createAdminClient()
  const eventId = paystackEventFingerprint(rawBody)
  const safePayload = safeEventPayload(event)

  const inserted = await admin.from('payment_events').insert({
    provider: 'paystack', provider_event_id: eventId, event_type: eventType, payload: safePayload,
    processing_started_at: new Date().toISOString(),
  }).select('id,processed_at').single()

  let eventRowId: number | null = inserted.data?.id || null
  if (inserted.error) {
    if (inserted.error.code !== '23505') return NextResponse.json({ ok: false }, { status: 500 })
    const existing = await admin.from('payment_events').select('id,processed_at,processing_started_at').eq('provider','paystack').eq('provider_event_id', eventId).maybeSingle()
    if (existing.data?.processed_at) return NextResponse.json({ ok: true, duplicate: true })
    eventRowId = existing.data?.id || null
    if (!eventRowId) return NextResponse.json({ ok: false }, { status: 500 })
    await admin.from('payment_events').update({ processing_started_at: new Date().toISOString(), processing_error: null }).eq('id', eventRowId)
  }

  try {
    const data = event.data || {}

    if (eventType === 'charge.success') {
      const reference = String(data.reference || '')
      if (reference) {
        // A signed webhook alone is not enough: this helper calls Paystack Verify,
        // checks the server-created Campus Link payment, activates the exact linked
        // subscription, and refreshes entitlements. This also makes charge.success
        // a safe recovery path if subscription.create is delayed or arrives out of order.
        const reconciled = await reconcileSuccessfulPaystackPayment(reference)
        if (!reconciled.ok && reconciled.status === 'failed') {
          throw new Error(`Verified charge reconciliation failed: ${reconciled.message || 'unknown'}`)
        }

        const { data: payment } = await admin
          .from('payments')
          .select('id,vendor_id')
          .eq('reference', reference)
          .maybeSingle()
        if (payment && eventRowId) {
          await admin.from('payment_events').update({ payment_id: payment.id, vendor_id: payment.vendor_id }).eq('id', eventRowId)
        }
      }
    }

    if (eventType === 'subscription.create') {
      const customerCode = data.customer?.customer_code
      const planCode = data.plan?.plan_code
      if (customerCode && planCode) {
        const [{ data: customer }, { data: plan }] = await Promise.all([
          admin.from('billing_customers').select('vendor_id').eq('provider_customer_code', customerCode).maybeSingle(),
          admin.from('subscription_plans').select('id').eq('paystack_plan_code', planCode).maybeSingle(),
        ])
        if (customer?.vendor_id && plan?.id) {
          // A subscription.create notification is not proof that the exact
          // server-created CampusMode payment was settled for the right amount.
          // Only charge.success -> Paystack Verify -> reconcile may first
          // activate Pro. Save provider identifiers on the existing pending
          // checkout too, so out-of-order subscription.create is not lost.
          const { data: existing } = await admin.from('subscriptions')
            .select('id,status').eq('vendor_id', customer.vendor_id).eq('plan_id', plan.id)
            .in('status', ['inactive', 'active']).order('created_at',{ascending:false}).limit(1).maybeSingle()
          if (existing?.id) {
            const { error: updateError } = await admin.from('subscriptions').update({
              provider_customer_code: customerCode,
              provider_subscription_code: data.subscription_code || null,
              provider_email_token: data.email_token || null,
              current_period_end: data.next_payment_date || null,
              updated_at: new Date().toISOString(),
            }).eq('id', existing.id)
            if (updateError) throw updateError
          }
        }
      }
    }

    if (['subscription.not_renew','subscription.disable','invoice.payment_failed','invoice.update'].includes(eventType)) {
      const subscriptionCode = data.subscription_code || data.subscription?.subscription_code
      if (subscriptionCode) {
        const { data: localSub } = await admin.from('subscriptions').select('id,vendor_id').eq('provider_subscription_code', subscriptionCode).maybeSingle()
        if (localSub) {
          const now = new Date()
          if (eventType === 'subscription.not_renew') await admin.from('subscriptions').update({ status:'non_renewing', cancel_at_period_end:true, updated_at:now.toISOString() }).eq('id',localSub.id)
          if (eventType === 'subscription.disable') await admin.from('subscriptions').update({ status:'cancelled', cancelled_at:now.toISOString(), current_period_end:now.toISOString(), updated_at:now.toISOString() }).eq('id',localSub.id)
          if (eventType === 'invoice.payment_failed') await admin.from('subscriptions').update({ status:'attention', grace_period_ends_at:new Date(now.getTime()+3*86400000).toISOString(), updated_at:now.toISOString() }).eq('id',localSub.id)
          if (eventType === 'invoice.update' && data.paid === true) {
            // A signed invoice event is not enough to grant/restore entitlements.
            // Paystack's transaction verification must match the authoritative
            // local subscription plan amount, currency and account.
            const reference = typeof data.transaction === 'object'
              ? String(data.transaction?.reference || '')
              : String(data.reference || '')
            const { data: localBilling } = await admin.from('subscriptions')
              .select('plan_id,provider_customer_code').eq('id', localSub.id).single()
            const { data: expectedPlan } = localBilling?.plan_id
              ? await admin.from('subscription_plans').select('price_kobo,currency,paystack_plan_code')
                .eq('id', localBilling.plan_id).single()
              : { data: null }
            if (reference && expectedPlan && localBilling) {
              const verified = await verifyPaystackTransaction(reference)
              const tx: any = verified.data
              const matches = String(tx?.status) === 'success'
                && String(tx?.reference) === reference
                && Number(tx?.amount) === Number(expectedPlan.price_kobo)
                && String(tx?.currency || '').toUpperCase() === String(expectedPlan.currency).toUpperCase()
                && String(tx?.customer?.customer_code || '') === String(localBilling.provider_customer_code)
                && (!tx?.plan?.plan_code || String(tx.plan.plan_code) === String(expectedPlan.paystack_plan_code))
              if (!matches) throw new Error('Paystack renewal transaction verification mismatch')
              const { error: renewalError } = await admin.from('subscriptions').update({
                status: 'active', grace_period_ends_at: null,
                last_payment_at: tx.paid_at || now.toISOString(),
                current_period_end: data.subscription?.next_payment_date || data.next_payment_date || null,
                updated_at: now.toISOString(),
              }).eq('id', localSub.id)
              if (renewalError) throw renewalError
            } else {
              // Do not grant Pro on an unverifiable invoice. Log a non-secret
              // diagnostic and investigate with Paystack TEST webhook payloads.
              console.warn('Paystack paid invoice deferred: no verifiable renewal reference or plan')
            }
          }
          await refreshEntitlements(admin, localSub.vendor_id)
        }
      }
    }

    if (eventRowId) await admin.from('payment_events').update({ processed_at: new Date().toISOString(), processing_error: null }).eq('id', eventRowId)
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Paystack webhook processing failed', error)
    if (eventRowId) await admin.from('payment_events').update({ processing_error: error instanceof Error ? error.message.slice(0,500) : 'unknown_error' }).eq('id', eventRowId)
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}
