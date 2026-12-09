#!/usr/bin/env node
'use strict';

// 先启动指向独立测试库的 dev 后端与模拟微信，启用开发种子。
// BASE_URL、FAKE_WECHAT_URL、PG_CONTAINER、PG_USER、PG_DB 的含义见 lib.cjs。
// PG_DB 须以 inspection_e2e_companions_ 开头。每轮新建测试客户，保留本次单据以便回查。
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { call, fake, key, login, psql } = require('./lib.cjs');

const OPEN_DAY = 'a2000000-0000-4000-8000-000000000005';
const OPEN_SESSION = 'a3000000-0000-4000-8000-000000000502';
const CHILD_SESSION = 'a3000000-0000-4000-8000-000000000202';
const VENUE_PROJECT = 'b4000000-0000-4000-8000-000000000101';
const PEOPLE = '/api/v1/activity-participants';

async function request(method, route, options, status) {
  const r = await call(method, route, options);
  assert.equal(r.status, status, `${method} ${route} expected ${status}, got ${r.status} (${r.json?.code ?? 'no error code'})`);
  return r.json;
}

function createTestAccount(database) {
  assert.match(database || '', /^inspection_e2e_companions_[a-z0-9_]+$/);
  assert.equal(psql('SELECT current_database()'), database);
  const id = randomUUID();
  const name = 'comp-' + id.slice(0, 18);
  // 复制开发库种子客户的口令摘要，仅允许修改本次创建的独立数据库。
  psql(`BEGIN;
    INSERT INTO identity_user (id, login_name, display_name, password_hash, default_organization_id)
    SELECT '${id}', '${name}', '参与人验收', password_hash, default_organization_id FROM identity_user WHERE login_name = 'dev-customer';
    INSERT INTO identity_organization_member (organization_id, user_id, member_status)
    SELECT default_organization_id, id, 'ACTIVE' FROM identity_user WHERE id='${id}';
    INSERT INTO identity_user_role (user_id, role_id, organization_id)
    SELECT '${id}', id, NULL FROM identity_role WHERE role_code = 'CUSTOMER';
    COMMIT;`);
  return { id, name };
}

function monthsAgo(months) {
  const today = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' })
    .formatToParts(new Date());
  const value = type => Number(today.find(part => part.type === type).value);
  return new Date(Date.UTC(value('year'), value('month') - 1 - months, 1)).toISOString().slice(0, 7);
}

function assertRelations(records) {
  assert.deepEqual(records.map(p => p.relation).sort(), ['ADULT_COMPANION', 'CHILD']);
}

async function main() {
  const user = createTestAccount(process.env.PG_DB);
  // 该账号只存在于刚核对的测试库。若 API 指向其他后端，在产生业务数据前登录即会失败。
  const token = await login(user.name);
  const otherToken = await login('dev-customer');
  const add = (body, status) => request('POST', PEOPLE, { token, body }, status);
  const adult = { name: '成年同行甲', birthMonth: monthsAgo(18 * 12), relation: 'ADULT_COMPANION' };
  const child = { name: '未成年子女乙', birthMonth: monthsAgo(10 * 12), relation: 'CHILD' };
  await add({ ...adult, birthMonth: monthsAgo(18 * 12 - 1) }, 400);
  await add({ ...child, birthMonth: adult.birthMonth, guardianConfirmed: true }, 400);
  await add(child, 400);
  await add({ ...child, guardianConfirmed: false }, 400);
  const savedAdult = await add(adult, 201);
  const savedChild = await add({ ...child, guardianConfirmed: true }, 201);
  // 旧客户端省略 relation 仍按子女处理。
  const legacy = await add({ name: '兼容子女丙', birthMonth: child.birthMonth, guardianConfirmed: true }, 201);
  assert.equal(legacy.relation, 'CHILD');
  assertRelations([savedAdult, savedChild]);
  const ids = [savedAdult.participantId, savedChild.participantId];
  assert.equal(psql(`SELECT string_agg(relation || ':' || (guardian_confirmed_at IS NOT NULL)::text, ',' ORDER BY relation)
    FROM activity_participant WHERE id IN ('${ids[0]}','${ids[1]}') AND owner_id='${user.id}'`), 'ADULT_COMPANION:false,CHILD:true');
  assert.equal((await request('GET', PEOPLE, { token: otherToken }, 200)).items.some(p => ids.includes(p.participantId)), false);
  console.log('PASS 新增、18 岁边界、监护确认、旧客户端、跨账号可见范围');

  const listFor = async session => (await request('GET', PEOPLE + '?sessionId=' + session, { token }, 200)).items;
  const open = (await listFor(OPEN_SESSION)).filter(p => ids.includes(p.participantId));
  assertRelations(open);
  assert.ok(open.every(p => p.eligibility.eligible));
  const restricted = await listFor(CHILD_SESSION);
  assert.equal(restricted.find(p => p.participantId === ids[0]).eligibility.reason, 'OVER_MAX_AGE');
  assert.equal(restricted.find(p => p.participantId === ids[1]).eligibility.eligible, true);
  const activityBefore = Number(psql(`SELECT enrolled_count FROM activity_session WHERE id='${OPEN_SESSION}'`));
  const enrollment = await request('POST', '/api/v1/activity-enrollments', { token, headers: { 'Idempotency-Key': key() },
    body: { activityId: OPEN_DAY, sessionId: OPEN_SESSION, participantIds: ids, noticeAgreed: true } }, 201);
  const enrollmentPath = '/api/v1/activity-enrollments/' + enrollment.enrollmentId;
  const receipt = await request('GET', enrollmentPath, { token }, 200);
  assertRelations(receipt.tickets);
  assert.ok(receipt.tickets.every(t => t.status === 'ACTIVE' && t.ticketCode));
  assert.equal(new Set(receipt.tickets.map(t => t.ticketCode)).size, 2);
  assert.equal(Number(psql(`SELECT enrolled_count FROM activity_session WHERE id='${OPEN_SESSION}'`)), activityBefore + 2);
  assert.equal(psql(`SELECT string_agg(participant_relation, ',' ORDER BY participant_relation)
    FROM activity_enrollment_ticket WHERE enrollment_id='${enrollment.enrollmentId}'`), 'ADULT_COMPANION,CHILD');
  await request('GET', enrollmentPath, { token: otherToken }, 404);
  console.log('PASS 免费活动按场次校验资格、两人报名、一人一码和持久化');

  const slot = psql(`SELECT id FROM venue_session WHERE project_id='${VENUE_PROJECT}' AND status='ACTIVE'
    AND starts_at > now() + interval '1 hour' AND capacity-booked_count >= 2 ORDER BY starts_at,id LIMIT 1`);
  assert.match(slot, /^[a-f0-9-]{36}$/);
  const participants = (await request('GET', `/api/v1/venue-sessions/${slot}/participants`, { token }, 200)).items
    .filter(p => ids.includes(p.participantId));
  assertRelations(participants);
  assert.ok(participants.every(p => p.eligible));
  const before = Number(psql(`SELECT booked_count FROM venue_session WHERE id='${slot}'`));
  const amount = 2 * Number(psql(`SELECT price_amount_minor FROM venue_project WHERE id='${VENUE_PROJECT}'`));
  assert.ok(amount > 0);
  const booking = await request('POST', '/api/v1/venue-bookings', { token, headers: { 'Idempotency-Key': key() },
    body: { sessionId: slot, participantIds: ids, expectedAmountMinor: amount, noticeAgreed: true } }, 201);
  assert.equal(booking.status, 'PENDING_PAYMENT');
  assert.equal(booking.people, 2);
  const order = booking.payment.tradeOrderId;
  const launch = await call('POST', `/api/v1/trade/orders/${order}/payments`, { token, headers: { 'Idempotency-Key': key() }, body: { channel: 'WECHAT_APP' } });
  assert.ok([200, 201].includes(launch.status), '本机微信模拟渠道预支付失败');
  const outNo = psql(`SELECT out_trade_no FROM trade_payment WHERE order_id='${order}' ORDER BY created_at DESC LIMIT 1`);
  assert.equal((await fake('POST', `/_control/pay/${outNo}?notify=1`)).status, 200);
  const bookingPath = '/api/v1/venue-bookings/' + booking.bookingId;
  const confirmed = await request('GET', bookingPath, { token }, 200);
  assert.equal(confirmed.status, 'CONFIRMED');
  assert.match(confirmed.code, /^VEN-/);
  assertRelations(confirmed.participants);
  assert.equal(confirmed.payment.amountMinor, amount);
  assert.equal(psql(`SELECT string_agg(participant_relation, ',' ORDER BY participant_relation)
    FROM venue_booking_participant WHERE booking_id='${booking.bookingId}' AND active`), 'ADULT_COMPANION,CHILD');
  assert.equal(Number(psql(`SELECT booked_count FROM venue_session WHERE id='${slot}'`)), before + 2);
  await request('GET', bookingPath, { token: otherToken }, 404);
  console.log('PASS 到馆资格、两人占位、模拟微信付款、预约码及两人关系持久化');
  console.log('PASS', process.env.PG_DB, 'activity', enrollment.enrollmentId, 'venue', booking.bookingId);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
