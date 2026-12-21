#!/usr/bin/env node
'use strict';

// 2026-12-02 状态机收尾的冒烟（docs/delivery/问题关闭记录.md R-18–R-21）：
//   R-18 退款到账回补库存：付款后取消、退货验收（勾 / 不勾“报废”）各走一遍，看供给可售数和预占状态；
//   R-19 全额退款收回赠课：买附带课程的套装、自提完成开课，商家全额退款到账后赠课变成 REVOKED、不能再播；
//   R-20 业务来源订单完结：课程付款后 complete_after = 付款 + 7 天，挪到过去等定时任务标 COMPLETED；
//        租赁归还确认后交易订单直接 COMPLETED；注销条件“没有进行中的订单”随之放行；
//   R-21 租赁付款超时：询价单回到 QUOTED，再确认生成新订单；报价过期时标 EXPIRED，商家重新报价。
// 用法同其他交易冒烟：BASE_URL、FAKE_WECHAT_URL、PG_CONTAINER。只对本机后端和本机模拟微信运行。

const { BUYER, offerId, check, call, fake, psql, login, acceptBuyerAgreements, cleanupBuyer, key, waitFor, finish } = require('./lib.cjs');

const KIT = offerId('101', '1'); // 编程机器人探索套装：有限库存（种子 12），附带编程机器人入门课
const ROBOT_COURSE = 'd7c00000-0000-4000-8000-000000000002';
const FLY = 'd7c00000-0000-4000-8000-000000000001';
const FLY_PRICE = 19900;
const RENTAL_OFFER = offerId('401', '1');
const DAILY = 38000;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const etag = (version) => `"${version}"`;
const beijingDate = (days) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });

const orderStatus = (id) => psql(`SELECT status FROM trade_order WHERE id='${id}'`);
const completeAfter = (id) => psql(`SELECT complete_after FROM trade_order WHERE id='${id}'`);
const stock = () => Number(psql(`SELECT stock_quantity FROM mall_offer WHERE id='${KIT}'`));
const holds = (id) => psql(`SELECT string_agg(status, ',' ORDER BY offer_id) FROM mall_stock_hold WHERE order_id='${id}'`);
const outTradeNo = (id) => psql(`SELECT out_trade_no FROM trade_payment WHERE order_id='${id}' ORDER BY created_at DESC LIMIT 1`);
const outRefundNos = (id) => psql(`SELECT string_agg(out_refund_no, ' ' ORDER BY created_at) FROM trade_refund WHERE order_id='${id}'`).split(' ').filter(Boolean);
const transitions = (id) => psql(`SELECT string_agg(to_status || '/' || cause, ',' ORDER BY occurred_at, created_at) FROM trade_state_transition WHERE order_id='${id}'`);
const inquiryStatus = (id) => psql(`SELECT status FROM rental_inquiry WHERE id='${id}'`);
const rentalEvents = (id) => psql(`SELECT string_agg(event_type, ',' ORDER BY occurred_at, created_at) FROM rental_event WHERE inquiry_id='${id}'`);

const rentalInquiries = new Set();
let customer;
let merchant;
let addressId;
let originalStock;

async function paidMallOrder(mode) {
  const price = Number(psql(`SELECT price_amount_minor FROM mall_offer WHERE id='${KIT}'`));
  const body = { cityCode: '370500', offerId: KIT, quantity: 1, deliveryMode: mode, expectedPayableMinor: price, ...(mode === 'EXPRESS' ? { addressId } : {}) };
  const submitted = await call('POST', '/api/v1/trade/orders', { token: customer, headers: { 'Idempotency-Key': key() }, body });
  if (submitted.status !== 201) throw new Error('submit ' + JSON.stringify(submitted.json));
  const id = submitted.json.orderId;
  const launched = await call('POST', `/api/v1/trade/orders/${id}/payments`, { token: customer, headers: { 'Idempotency-Key': key() }, body: { channel: 'WECHAT_APP' } });
  if (launched.status !== 200) throw new Error('launch ' + JSON.stringify(launched.json));
  const paid = await fake('POST', `/_control/pay/${outTradeNo(id)}?notify=1`);
  if (paid.json?.notification?.status !== 204 || orderStatus(id) !== 'PAID') throw new Error('pay ' + JSON.stringify(paid.json));
  return (await call('GET', `/api/v1/trade/orders/${id}`, { token: customer })).json;
}

/** 让模拟微信把这张订单上所有还没到账的退款报成功，并等订单到 status。 */
async function settleRefunds(orderId, status) {
  for (const no of outRefundNos(orderId)) {
    await fake('POST', `/_control/refund/${no}?status=SUCCESS&notify=1`);
  }
  return waitFor(() => orderStatus(orderId) === status, 20);
}

async function ship(order) {
  const r = await call('POST', `/api/v1/provider/trade/orders/${order.orderId}/shipment`, {
    token: merchant, headers: { 'Idempotency-Key': key(), 'If-Match': etag(order.version) },
    body: { carrierName: '示例快递', trackingNo: 'SF' + Date.now() } });
  if (r.status !== 200) throw new Error('ship ' + JSON.stringify(r.json));
  return r.json;
}

async function upload(slot) {
  const form = new FormData();
  form.append('slot', slot);
  form.append('file', new Blob([PNG], { type: 'image/png' }), 'evidence.png');
  const response = await fetch(`${require('./lib.cjs').BASE}/api/v1/trade/aftersale-images`, { method: 'POST', headers: { Authorization: `Bearer ${customer}` }, body: form });
  return (await response.json()).imageId;
}

/** 发货、七天无理由退货、商家同意、买家寄回、商家验收（restock 按参数），返回售后单 ID。 */
async function returnFlow(order, restock) {
  const shipped = await ship(order);
  const applied = await call('POST', `/api/v1/trade/orders/${order.orderId}/aftersales`, {
    token: customer, headers: { 'Idempotency-Key': key() },
    body: { kind: 'RETURN_REFUND', reason: 'NO_REASON_7D', description: '不想要了', imageIds: [await upload('PRODUCT'), await upload('PACKAGE')] } });
  if (applied.status !== 201) throw new Error('apply ' + JSON.stringify(applied.json));
  const id = applied.json.aftersaleId;
  let detail = (await call('GET', `/api/v1/provider/trade/aftersales/${id}`, { token: merchant })).json;
  let r = await call('POST', `/api/v1/provider/trade/aftersales/${id}/approval`, { token: merchant, headers: { 'If-Match': etag(detail.version) }, body: {} });
  if (r.status !== 200) throw new Error('approve ' + JSON.stringify(r.json));
  r = await call('POST', `/api/v1/trade/aftersales/${id}/return-shipment`, { token: customer, headers: { 'If-Match': etag(r.json.version) }, body: { carrierName: '示例快递', trackingNo: 'RT' + Date.now() } });
  if (r.status !== 200) throw new Error('waybill ' + JSON.stringify(r.json));
  detail = (await call('GET', `/api/v1/provider/trade/aftersales/${id}`, { token: merchant })).json;
  r = await call('POST', `/api/v1/provider/trade/aftersales/${id}/receipt`, {
    token: merchant, headers: { 'If-Match': etag(detail.version) },
    body: restock ? {} : { note: '外壳摔裂，报废', restock: false } });
  if (r.status !== 200) throw new Error('receipt ' + JSON.stringify(r.json));
  check(`receipt recorded restock=${restock}`, psql(`SELECT restock FROM trade_aftersale WHERE id='${id}'`) === (restock ? 't' : 'f'));
  return { id, shipped };
}

async function restockSmoke() {
  console.log('\n# R-18 退款到账回补库存');
  const before = stock();

  // 付款后、发货前取消：退完回库。
  const a = await paidMallOrder('EXPRESS');
  check('paying reserves one unit', stock() === before - 1 && holds(a.orderId) === 'SOLD', { stock: stock(), holds: holds(a.orderId) });
  let r = await call('POST', `/api/v1/trade/orders/${a.orderId}/cancel`, { token: customer, headers: { 'Idempotency-Key': key(), 'If-Match': etag(a.version) } });
  check('paid order cancels into refunding', r.status === 200 && r.json.status === 'REFUNDING', r.json);
  check('nothing is restocked before the refund arrives', stock() === before - 1);
  check('refund arrives and the order is refunded', await settleRefunds(a.orderId, 'REFUNDED'));
  check('cancelled order restocks its unit once', stock() === before && holds(a.orderId) === 'RESTOCKED', { stock: stock(), holds: holds(a.orderId) });

  // 退货验收、不勾报废：退完回库。
  const b = await paidMallOrder('EXPRESS');
  check('second order reserves again', stock() === before - 1);
  await returnFlow(b, true);
  check('return refund arrives', await settleRefunds(b.orderId, 'REFUNDED'));
  check('returned goods go back to stock', stock() === before && holds(b.orderId) === 'RESTOCKED', { stock: stock(), holds: holds(b.orderId) });

  // 退货验收、勾了报废：退完不回库。
  const c = await paidMallOrder('EXPRESS');
  await returnFlow(c, false);
  check('written-off return refund arrives', await settleRefunds(c.orderId, 'REFUNDED'));
  check('written-off goods stay out of stock', stock() === before - 1 && holds(c.orderId) === 'SOLD', { stock: stock(), holds: holds(c.orderId) });
  psql(`UPDATE mall_offer SET stock_quantity = stock_quantity + 1 WHERE id='${KIT}'`); // 把报废那一件补回去，别让种子库存越跑越少

  // 收货后商家部分退款：货在买家手里，不回库。
  const d = await paidMallOrder('PICKUP');
  r = await call('POST', `/api/v1/provider/trade/orders/${d.orderId}/pickup`, { token: merchant, headers: { 'Idempotency-Key': key(), 'If-Match': etag(d.version) }, body: { pickupCode: d.delivery.pickupCode } });
  check('pickup completes the order', r.json?.status === 'COMPLETED', r.json);
  r = await call('POST', `/api/v1/provider/trade/orders/${d.orderId}/refunds`, { token: merchant, headers: { 'Idempotency-Key': key() }, body: { amountMinor: 10000, reason: '少发一个配件' } });
  check('merchant partial refund accepted', r.status === 200 || r.status === 201, r.json);
  await settleRefunds(d.orderId, 'COMPLETED');
  check('partial refund after pickup does not restock', stock() === before - 1 && holds(d.orderId) === 'SOLD', { stock: stock(), holds: holds(d.orderId) });
  psql(`UPDATE mall_offer SET stock_quantity = stock_quantity + 1 WHERE id='${KIT}'`); // 自提走掉的那一件也补回种子库存
  return d;
}

async function bundleRevokeSmoke() {
  console.log('\n# R-19 全额退款收回赠课');
  const order = await paidMallOrder('PICKUP');
  let r = await call('POST', `/api/v1/provider/trade/orders/${order.orderId}/pickup`, { token: merchant, headers: { 'Idempotency-Key': key(), 'If-Match': etag(order.version) }, body: { pickupCode: order.delivery.pickupCode } });
  check('kit order completes at pickup', r.json?.status === 'COMPLETED', r.json);
  const enrollment = psql(`SELECT id FROM course_enrollment WHERE account_id='${BUYER}' AND course_id='${ROBOT_COURSE}' AND bundle_order_id='${order.orderId}'`);
  check('the bundled course opened', enrollment && psql(`SELECT status FROM course_enrollment WHERE id='${enrollment}'`) === 'ACTIVE', enrollment);
  const lesson = psql(`SELECT id FROM course_lesson WHERE course_id='${ROBOT_COURSE}' ORDER BY sort_order, id LIMIT 1`);
  r = await call('POST', `/api/v1/course-enrollments/${enrollment}/lessons/${lesson}/playback`, { token: customer });
  check('the bundled course plays while the order stands', r.status === 200, r.json);

  r = await call('POST', `/api/v1/provider/trade/orders/${order.orderId}/refunds`, { token: merchant, headers: { 'Idempotency-Key': key() }, body: { amountMinor: order.amounts.payableMinor, reason: '整单退货退款' } });
  check('merchant full refund accepted', r.status === 200 || r.status === 201, r.json);
  check('full refund arrives', await settleRefunds(order.orderId, 'REFUNDED'));
  check('the bundled course is revoked', psql(`SELECT status FROM course_enrollment WHERE id='${enrollment}'`) === 'REVOKED');
  check('a revoke event is recorded once', psql(`SELECT count(*) FROM course_enrollment_event WHERE enrollment_id='${enrollment}' AND event='BUNDLE_REVOKED'`) === '1');
  r = await call('POST', `/api/v1/course-enrollments/${enrollment}/lessons/${lesson}/playback`, { token: customer });
  check('the revoked course no longer plays', r.json?.code === 'COURSE_NOT_LEARNABLE', r.json);
  r = await call('GET', `/api/v1/course-enrollments/${enrollment}`, { token: customer });
  check('the App sees it as closed', r.json?.status === 'CLOSED', r.json?.status);
  psql(`UPDATE mall_offer SET stock_quantity = stock_quantity + 1 WHERE id='${KIT}'`); // 自提走掉又全额退款：按规则不回库，手动补回种子库存
}

async function completionSmoke() {
  console.log('\n# R-20 业务来源订单完结与注销条件');
  // 课程：付款后 complete_after = 付款时间 + 7 天；挪到过去，定时任务标为已完成。
  let r = await call('POST', '/api/v1/course-enrollments', { token: customer, headers: { 'Idempotency-Key': key() }, body: { courseId: FLY, expectedAmountMinor: FLY_PRICE } });
  const enrollment = r.json;
  const courseOrder = enrollment.payment.tradeOrderId;
  await call('POST', `/api/v1/trade/orders/${courseOrder}/payments`, { token: customer, headers: { 'Idempotency-Key': key() }, body: { channel: 'WECHAT_APP' } });
  await fake('POST', `/_control/pay/${outTradeNo(courseOrder)}?notify=1`);
  check('course order paid', await waitFor(() => orderStatus(courseOrder) === 'PAID', 15));
  const gap = psql(`SELECT extract(epoch FROM (complete_after - paid_at)) FROM trade_order WHERE id='${courseOrder}'`);
  check('course order completes 7 days after payment', Math.round(Number(gap)) === 7 * 86_400, { completeAfter: completeAfter(courseOrder), gap });
  r = await call('GET', '/api/v1/account/closure', { token: customer });
  check('open paid orders block account closure', r.status === 200 && r.json.conditions.some((c) => c.code === 'NO_OPEN_ORDERS' && c.met === false), r.json?.conditions);

  psql(`UPDATE trade_order SET complete_after = now() - interval '1 minute' WHERE id='${courseOrder}'`);
  check('the job completes the course order once due', await waitFor(() => orderStatus(courseOrder) === 'COMPLETED', 90), transitions(courseOrder));
  check('completion is recorded as AUTO_COMPLETE', transitions(courseOrder).endsWith('COMPLETED/AUTO_COMPLETE'), transitions(courseOrder));
  r = await call('GET', `/api/v1/course-enrollments/${enrollment.enrollmentId}`, { token: customer });
  check('the course itself stays open', r.json?.status === 'ACTIVE', r.json?.status);

  // 租赁：归还确认后交易订单直接已完成。
  const c = await contracted();
  await call('POST', `/api/v1/trade/orders/${c.tradeOrderId}/payments`, { token: customer, headers: { 'Idempotency-Key': key() }, body: { channel: 'WECHAT_APP' } });
  await fake('POST', `/_control/pay/${outTradeNo(c.tradeOrderId)}?notify=1`);
  check('rental order paid', await waitFor(() => orderStatus(c.tradeOrderId) === 'PAID', 15));
  check('rental orders have no natural end', completeAfter(c.tradeOrderId) === '');
  await call('POST', `/api/v1/provider/rental-orders/${c.rentalOrderId}/handover`, { token: merchant, body: { note: '配件齐全' } });
  await call('POST', `/api/v1/rental-orders/${c.rentalOrderId}/handover-confirmation`, { token: customer });
  await call('POST', `/api/v1/provider/rental-orders/${c.rentalOrderId}/return`, { token: merchant, body: { note: '无新增损伤' } });
  check('trade order still paid before the return is confirmed', orderStatus(c.tradeOrderId) === 'PAID');
  r = await call('POST', `/api/v1/rental-orders/${c.rentalOrderId}/return-confirmation`, { token: customer });
  check('rental ends', r.json?.status === 'ENDED', r.json);
  check('return confirmation completes the trade order', orderStatus(c.tradeOrderId) === 'COMPLETED' && transitions(c.tradeOrderId).endsWith('COMPLETED/SOURCE_COMPLETE'), transitions(c.tradeOrderId));
  r = await call('POST', `/api/v1/rental-orders/${c.rentalOrderId}/return-confirmation`, { token: customer });
  check('confirming again changes nothing', r.json?.status === 'ENDED' && (transitions(c.tradeOrderId).match(/COMPLETED/g) || []).length === 1);

  r = await call('GET', '/api/v1/account/closure', { token: customer });
  const open = r.json?.conditions?.find((cond) => cond.code === 'NO_OPEN_ORDERS');
  check('with every order finished the closure condition is satisfied', open?.met === true, r.json?.conditions);
}

async function submitInquiry(validUntil) {
  const r = await call('POST', '/api/v1/rental-inquiries', {
    token: customer, headers: { 'Idempotency-Key': key() },
    body: { offerId: RENTAL_OFFER, quantity: 1, startDate: beijingDate(3), days: 5, handoverMode: 'DELIVERY', returnMode: 'COLLECT', addressId, note: '状态机冒烟' } });
  if (r.status !== 201) throw new Error('inquiry ' + JSON.stringify(r.json));
  rentalInquiries.add(r.json.inquiryId);
  const q = await call('PUT', `/api/v1/provider/rental-inquiries/${r.json.inquiryId}/quote`, { token: merchant, body: {
    dailyRentMinor: DAILY, days: 5, quantity: 1, fees: [], scheduleAvailable: true, validUntil, terms: '押金不在线收取。' } });
  if (q.status !== 200) throw new Error('quote ' + JSON.stringify(q.json));
  return r.json.inquiryId;
}

async function confirm(inquiryId) {
  const read = await call('GET', `/api/v1/rental-inquiries/${inquiryId}`, { token: customer });
  return call('POST', `/api/v1/rental-inquiries/${inquiryId}/confirm`, { token: customer, headers: { 'If-Match': read.etag }, body: { quoteVersion: read.json.quote.version, agreed: true } });
}

async function contracted(validUntil = new Date(Date.now() + 3 * 86_400_000).toISOString()) {
  const inquiryId = await submitInquiry(validUntil);
  const r = await confirm(inquiryId);
  if (r.status !== 200) throw new Error('confirm ' + JSON.stringify(r.json));
  return { inquiryId, ...r.json };
}

/** 把付款截止挪到过去，等定时任务关掉这张待付款的交易订单。 */
async function timeOut(tradeOrderId) {
  psql(`UPDATE trade_order SET pay_before = now() - interval '1 minute' WHERE id='${tradeOrderId}'`);
  return waitFor(() => orderStatus(tradeOrderId) === 'CLOSED', 90);
}

async function rentalRepaySmoke() {
  console.log('\n# R-21 租赁付款超时后重新确认');
  const c = await contracted();
  check('inquiry confirmed', inquiryStatus(c.inquiryId) === 'CONFIRMED');
  check('payment times out and the trade order closes', await timeOut(c.tradeOrderId));
  check('the inquiry goes back to quoted', inquiryStatus(c.inquiryId) === 'QUOTED' && rentalEvents(c.inquiryId).endsWith('PAYMENT_CLOSED,QUOTE_REOPENED'), rentalEvents(c.inquiryId));
  let r = await call('GET', `/api/v1/rental-inquiries/${c.inquiryId}`, { token: customer });
  check('the App may confirm again and sees the closed order', r.json?.confirmable === true && r.json.order?.status === 'CLOSED', r.json);
  r = await confirm(c.inquiryId);
  check('confirming again makes a new rental order and trade order', r.status === 200 && r.json.rentalOrderId !== c.rentalOrderId && r.json.tradeOrderId !== c.tradeOrderId, r.json);
  const second = r.json;
  check('one open order per inquiry', psql(`SELECT count(*) FROM rental_order WHERE inquiry_id='${c.inquiryId}' AND status <> 'CLOSED'`) === '1');
  r = await call('GET', `/api/v1/rental-inquiries/${c.inquiryId}`, { token: customer });
  check('the inquiry points at the live order', r.json?.order?.rentalOrderId === second.rentalOrderId && r.json.status === 'CONFIRMED', r.json?.order);
  await call('POST', `/api/v1/trade/orders/${second.tradeOrderId}/payments`, { token: customer, headers: { 'Idempotency-Key': key() }, body: { channel: 'WECHAT_APP' } });
  await fake('POST', `/_control/pay/${outTradeNo(second.tradeOrderId)}?notify=1`);
  check('the new order can be paid', await waitFor(() => orderStatus(second.tradeOrderId) === 'PAID', 15));
  r = await call('GET', `/api/v1/rental-orders/${second.rentalOrderId}`, { token: customer });
  check('the new rental order awaits handover', r.json?.status === 'AWAITING_HANDOVER', r.json?.status);
  r = await call('GET', `/api/v1/rental-orders/${c.rentalOrderId}`, { token: customer });
  check('the old rental order stays closed', r.json?.status === 'CLOSED', r.json?.status);

  // 报价过期：询价单标为过期，商家重新报价后客户再确认。
  const e = await contracted(new Date(Date.now() + 90_000).toISOString());
  psql(`UPDATE rental_quote SET quoted_at = now() - interval '3 minutes', valid_until = now() - interval '1 minute' WHERE inquiry_id='${e.inquiryId}'`); // 报价要晚于报出时间，一起往前挪
  check('second payment times out', await timeOut(e.tradeOrderId));
  check('a lapsed quote expires the inquiry', inquiryStatus(e.inquiryId) === 'EXPIRED' && rentalEvents(e.inquiryId).endsWith('PAYMENT_CLOSED,QUOTE_EXPIRED'), rentalEvents(e.inquiryId));
  r = await confirm(e.inquiryId).catch((error) => ({ status: 0, json: String(error) }));
  check('confirming an expired quote is refused', r.status === 409 && r.json?.code === 'RENTAL_QUOTE_EXPIRED', r.json);
  r = await call('PUT', `/api/v1/provider/rental-inquiries/${e.inquiryId}/quote`, { token: merchant, body: {
    dailyRentMinor: DAILY, days: 5, quantity: 1, fees: [], scheduleAvailable: true, validUntil: new Date(Date.now() + 86_400_000).toISOString(), terms: '押金不在线收取。' } });
  check('the lessor requotes without a new inquiry', r.status === 200 && r.json.status === 'QUOTED' && r.json.quote.version === 2, r.json);
  r = await confirm(e.inquiryId);
  check('the customer confirms the new quote', r.status === 200 && r.json.rentalOrderId !== e.rentalOrderId, r.json);
}

function cleanup() {
  const ids = [...rentalInquiries].map((id) => `'${id}'`).join(',');
  psql(`
    BEGIN;
    DELETE FROM course_lesson_progress WHERE enrollment_id IN (SELECT id FROM course_enrollment WHERE account_id = '${BUYER}');
    DELETE FROM course_enrollment_event WHERE enrollment_id IN (SELECT id FROM course_enrollment WHERE account_id = '${BUYER}');
    DELETE FROM course_enrollment WHERE account_id = '${BUYER}';
    DELETE FROM trade_aftersale_event WHERE aftersale_id IN (SELECT id FROM trade_aftersale WHERE buyer_id = '${BUYER}');
    DELETE FROM trade_aftersale_image WHERE aftersale_id IN (SELECT id FROM trade_aftersale WHERE buyer_id = '${BUYER}') OR (aftersale_id IS NULL AND uploaded_by = '${BUYER}');
    DELETE FROM trade_aftersale WHERE buyer_id = '${BUYER}';
    DELETE FROM mall_stock_hold WHERE order_id IN (SELECT id FROM trade_order WHERE buyer_id = '${BUYER}');
    DELETE FROM mall_stock_order WHERE order_id IN (SELECT id FROM trade_order WHERE buyer_id = '${BUYER}');
    ${ids ? `DELETE FROM rental_order WHERE inquiry_id IN (${ids}); DELETE FROM rental_inquiry WHERE id IN (${ids});` : ''}
    COMMIT;
  `);
  cleanupBuyer();
  if (originalStock !== undefined) {
    psql(`UPDATE mall_offer SET stock_quantity = ${originalStock} WHERE id='${KIT}'`);
  }
}

async function main() {
  customer = await login('dev-customer');
  await acceptBuyerAgreements(customer);
  merchant = await login('dev-merchant');
  cleanup();
  originalStock = stock();
  check('the kit offer has finite stock to begin with', Number.isInteger(originalStock) && originalStock > 4, originalStock);
  addressId = (await call('POST', '/api/v1/account/addresses', { token: customer, body: { recipientName: '王女士', phone: '13800002026', cityCode: '370500', detail: '东营区 示例路 88 号', isDefault: true } })).json.addressId;

  // 先跑赠课：库存那一节里的自提单也会开通同一门赠课，顺序反了就对不上订单。
  await bundleRevokeSmoke();
  await restockSmoke();
  await completionSmoke();
  await rentalRepaySmoke();
}

main().then(() => finish(cleanup)(), finish(cleanup));
