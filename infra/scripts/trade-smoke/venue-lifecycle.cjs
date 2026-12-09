#!/usr/bin/env node
'use strict';

// 需要独立开发库与对应的本机 API。保留本次交易与审计记录，供验收后回查。
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { BASE, call, key, login, psql } = require('./lib.cjs');

const PROVIDER = '/api/v1/provider/venues';
const OPS = '/api/v1/ops/venues';
const city = '370500';

async function request(method, path, options, expected, code) {
  const result = await call(method, path, options);
  assert.equal(result.status, expected,
    `${method} ${path}: ${result.status} ${result.json?.code ?? ''} ${result.json?.message ?? ''}`);
  if (code) assert.equal(result.json.code, code);
  return result.json;
}

function isolatedActor(seed) {
  const db = process.env.PG_DB || '';
  assert.match(db, /^inspection_e2e_venue_lifecycle_[a-z0-9_]+$/);
  assert.equal(psql('SELECT current_database()'), db);
  assert.equal(new URL(BASE).hostname, '127.0.0.1');
  assert.ok(['dev-organizer', 'dev-operator'].includes(seed));
  const id = randomUUID();
  const name = 'qa-venue-' + id.slice(0, 15);
  psql(`BEGIN;
    INSERT INTO identity_user (id, login_name, display_name, password_hash, default_organization_id)
    SELECT '${id}', '${name}', '场馆验收人员', customer.password_hash, seed.default_organization_id
    FROM identity_user seed CROSS JOIN identity_user customer
    WHERE seed.login_name='${seed}' AND customer.login_name='dev-customer';
    INSERT INTO identity_organization_member (organization_id, user_id)
    SELECT m.organization_id, '${id}' FROM identity_organization_member m
    JOIN identity_user u ON u.id=m.user_id WHERE u.login_name='${seed}';
    INSERT INTO identity_user_role (user_id, role_id, organization_id)
    SELECT '${id}', r.role_id, r.organization_id FROM identity_user_role r
    JOIN identity_user u ON u.id = r.user_id WHERE u.login_name='${seed}';
    COMMIT;`);
  // 这个账号只在本次独立库存在；API 连错数据库时登录失败。
  return name;
}

function completeVenue(name, date) {
  return {
    name, cityCode: city, address: '体验路 1 号', coverUrl: 'https://media.dev.localhost/venue/cover.png',
    opensAt: '08:00', closesAt: '18:00', projectSummary: '机器人操作体验', checkinOpensMinutes: 20,
    infoItems: [{label: '到馆须知', content: '凭预约码入场'}],
    projects: [{
      project: { name: '机器人体验', durationMinutes: 30, priceAmountMinor: 0, minAge: null, capacity: 6, sortOrder: 1 },
      sessionPlans: [{
        fromDate: date, toDate: date, weekdays: ['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'],
        startTimes: ['09:00','13:00'], capacity: 6,
      }],
    }],
    devices: [{category:'ROBOT',name:'体验机器人',summary:'现场演示',trialMode:'DISPLAY_ONLY',sortOrder:1}],
  };
}

async function main() {
  const actor = await login(isolatedActor('dev-organizer'));
  const platform = await login(isolatedActor('dev-operator'));
  const other = await login('dev-provider');
  const customer = await login('dev-customer');
  if (process.env.VENUE_LEGACY_SNAPSHOT) {
    const before = JSON.parse(readFileSync(process.env.VENUE_LEGACY_SNAPSHOT, 'utf8'));
    const after = await request('GET', PROVIDER+'/'+before.id, {token:actor}, 200);
    for (const field of ['operatorId', 'name', 'address', 'infoItems']) assert.deepEqual(after[field],before[field]);
    assert.equal(after.venueId,before.id);
    assert.equal(after.status,'OFFLINE');
    await request('GET','/api/v1/venues/'+before.id+'?cityCode='+city,{},404);
    console.log('PASS 升级前已有草稿保留原 ID 和资料，转换为未上线');
  }
  const date = new Date(Date.now() + 2 * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
  const body = completeVenue('联合验收' + key().slice(0, 8), date);
  const create = (args, token, commandKey, status) => request('POST', PROVIDER,
    { token, headers:{'Idempotency-Key':commandKey}, body:args }, status);

  const commandKey = key();
  const malformed = { ...body, devices:[{ ...body.devices[0], category:'UNKNOWN' }] };
  await create(malformed, actor, commandKey, 400);
  assert.equal(psql(`SELECT count(*) FROM venue WHERE name='${body.name}'`),'0');
  let venue = await create(body, actor, commandKey, 201);
  const id = venue.venueId;
  const managementPath = PROVIDER + '/' + id;
  const publicPath = '/api/v1/venues/' + id;
  const detail = () => request('GET', managementPath, {token:actor}, 200);
  const change = (action) => request('POST', managementPath+'/'+action, {token:actor,body:{version:venue.version}}, 200);
  const dispose = (token, version, status, code) => request('DELETE',managementPath+'?version='+version,{token},status,code);
  const visible = async (expected) => {
    await request('GET', publicPath+'?cityCode='+city, {}, expected ? 200 : 404);
    const list = await request('GET','/api/v1/venues?cityCode='+city+'&page=1&size=50',{},200);
    assert.equal(list.items.some(item => item.venueId === id),expected);
  };
  assert.equal(venue.status,'OFFLINE');
  assert.equal(venue.infoItems[0].content,body.infoItems[0].content);
  assert.equal(venue.projects.length,1);
  assert.equal(venue.devices.length,1);
  assert.deepEqual(venue.publishMissing,[]);
  const replay = await create(body,actor,commandKey,200);
  assert.equal(replay.venueId,id);
  assert.equal(psql(`SELECT count(*) FROM venue_session WHERE project_id='${venue.projects[0].projectId}'`),'2');
  await visible(false);
  await dispose(other, venue.version, 404);
  await request('GET',OPS+'/'+id,{token:customer},403);
  console.log('PASS 完整创建、异常回滚、幂等、归属与未上线可见性');

  venue = await change('publish');
  assert.equal(venue.status,'PUBLISHED');
  await visible(true);
  const favoritePath = '/api/v1/favorites/VENUE/'+id+'?cityCode='+city;
  await request('PUT',favoritePath,{token:customer},201);
  const articlesPath = '/api/v1/ops/content/articles';
  const article=await request('POST',articlesPath,{token:platform,headers:{'Idempotency-Key':key()},
    body:{kind:'KNOWLEDGE',title:'到馆体验介绍',authorKind:'PLATFORM',authorName:'场馆运营',
      refs:[{type:'VENUE',refId:id,title:venue.name}]}},201);
  await dispose(actor,venue.version,409,'OPS_VENUE_REFERENCED');
  await request('DELETE',articlesPath+'/'+article.articleId+'?version='+article.version,{token:platform},200);
  assert.equal((await request('GET',publicPath+'/devices?cityCode='+city,{},200)).items[0].name,body.devices[0].name);
  const slots=await request('GET',publicPath+'/sessions?cityCode='+city+'&projectId='+venue.projects[0].projectId+'&date='+date,{},200);
  assert.equal(slots.sessions.length,2);
  const slot=slots.sessions[0].sessionId;
  const self=(await request('GET','/api/v1/activity-participants',{token:customer},200)).items.find(p=>p.relation==='SELF');
  const bookOptions = sessionId => ({token:customer,headers:{'Idempotency-Key':key()},
    body:{sessionId,participantIds:[self.participantId],expectedAmountMinor:0,noticeAgreed:true}});
  const booking=await request('POST','/api/v1/venue-bookings',bookOptions(slot),201);
  const bookingPath='/api/v1/venue-bookings/'+booking.bookingId;
  assert.equal(booking.status,'CONFIRMED');
  await dispose(actor,venue.version,409,'OPS_VENUE_HAS_ACTIVE_BOOKINGS');
  venue=await change('offline');
  await visible(false);
  await dispose(actor,venue.version,409,'OPS_VENUE_HAS_ACTIVE_BOOKINGS');
  const preserved=await request('GET',bookingPath,{token:customer},200);
  assert.equal(preserved.code,booking.code);
  assert.equal(preserved.status,'CONFIRMED');
  console.log('PASS 上下线、名额、客户凭证及未结预约的删除保护');

  await request('POST',bookingPath+'/cancel',{token:customer},200);
  venue=await detail();
  venue=await change('publish');
  const visit=await request('POST','/api/v1/venue-bookings',bookOptions(slot),201);
  const secondSlot=slots.sessions[1].sessionId;
  const missed=await request('POST','/api/v1/venue-bookings',bookOptions(secondSlot),201);
  // 只调整该测试创建的两个场次，实际核销仍走场馆操作员接口。
  psql(`UPDATE venue_session SET starts_at=now()+interval '5 min', ends_at=now()+interval '35 min'
    WHERE id='${slot}';
    UPDATE venue_session SET starts_at=now()-interval '1 hour', ends_at=now()-interval '30 min'
    WHERE id='${secondSlot}';`);
  await request('POST','/api/v1/venue-checkins',{token:actor,body:{code:visit.code}},200);
  await dispose(actor,venue.version,204);
  await visible(false);
  await request('GET',managementPath,{token:actor},404);
  const managed=await request('GET',PROVIDER+'?keyword='+encodeURIComponent(body.name),{token:actor},200);
  assert.equal(managed.total,0);
  const history=await request('GET',bookingPath,{token:customer},200);
  assert.equal(history.status,'CANCELLED');
  assert.equal(history.venue.name,body.name);
  for (const [record,status] of [[visit,'CHECKED_IN'],[missed,'EXPIRED']]) {
    const historical=await request('GET','/api/v1/venue-bookings/'+record.bookingId,{token:customer},200);
    assert.equal(historical.status,status);
    assert.equal(historical.venue.name,body.name);
  }
  console.log('PASS 内容引用阻止删除、收藏不阻止删除、在线场馆直接删除、取消/核销/过期预约可回查');

  const platformVenue=await request('POST',OPS,{token:platform,headers:{'Idempotency-Key':key()},
    body:{...body,operatorId:venue.operatorId,name:body.name+'运营端'}},201);
  assert.equal(platformVenue.status,'OFFLINE');
  await request('DELETE',OPS+'/'+platformVenue.venueId+'?version='+platformVenue.version,{token:platform},204);
  await request('GET',OPS+'/'+platformVenue.venueId,{token:platform},404);
  console.log('PASS 平台运营入口创建和删除未上线场馆');

  const paidInput = completeVenue(body.name+'收费',date);
  const fee = 1200;
  paidInput.projects[0].project.priceAmountMinor = fee;
  const paidVenue = await create(paidInput,actor,key(),201);
  const paidPath = PROVIDER+'/'+paidVenue.venueId;
  const opened = await request('POST',paidPath+'/publish',{token:actor,body:{version:paidVenue.version}},200);
  const paidSlot = psql(`SELECT id FROM venue_session WHERE project_id='${opened.projects[0].projectId}' ORDER BY starts_at LIMIT 1`);
  const pendingOptions = bookOptions(paidSlot);
  pendingOptions.body.expectedAmountMinor = fee;
  const pending = await request('POST','/api/v1/venue-bookings',pendingOptions,201);
  assert.equal(pending.status,'PENDING_PAYMENT');
  await request('DELETE',paidPath+'?version='+opened.version,{token:actor},409,'OPS_VENUE_HAS_ACTIVE_BOOKINGS');
  await request('POST','/api/v1/venue-bookings/'+pending.bookingId+'/cancel',{token:customer},200);
  await request('DELETE',paidPath+'?version='+opened.version,{token:actor},204);
  console.log('PASS 收费待付款预约阻止删除，客户取消后可删除');

  const raceVenue=await create({...body,name:body.name+'并发'},actor,key(),201);
  const racePath=PROVIDER+'/'+raceVenue.venueId;
  const listed=await request('POST',racePath+'/publish',{token:actor,body:{version:raceVenue.version}},200);
  const raceSlot=psql(`SELECT id FROM venue_session WHERE project_id='${listed.projects[0].projectId}' ORDER BY starts_at LIMIT 1`);
  const [reserve,remove]=await Promise.all([
    call('POST','/api/v1/venue-bookings',bookOptions(raceSlot)),
    call('DELETE',racePath+'?version='+listed.version,{token:actor}),
  ]);
  if (reserve.status === 201) {
    assert.equal(remove.status,409);
    assert.equal(remove.json.code,'OPS_VENUE_HAS_ACTIVE_BOOKINGS');
    await request('GET',racePath,{token:actor},200);
  } else {
    assert.equal(reserve.status,404);
    assert.equal(remove.status,204);
    assert.equal(psql(`SELECT count(*) FROM venue_booking WHERE venue_id='${listed.venueId}'`),'0');
  }
  console.log('PASS 并发预约与删除一致（预约 '+reserve.status+'，删除 '+remove.status+'）');
  console.log('PASS',process.env.PG_DB,'venue',id,'booking',booking.bookingId);
}

main().catch(error=>{ console.error(error.message); process.exitCode=1; });
