import { describe, expect, it } from 'vitest'

import { describeResult, hasResultPage, resultPhase } from '../application/result-view'
import { s53Enrollment, s53Ticket } from './result-change-fixtures'

// The session runs 09:00–11:30 on 15 November, Beijing time.
const BEFORE = Date.parse('2026-11-14T02:00:00Z')
const DURING = Date.parse('2026-11-15T01:45:00Z')
const AFTER = Date.parse('2026-11-15T08:00:00Z')

const signed = (name: string, at: string, extra = {}) =>
  s53Ticket(name, { status: 'CHECKED_IN', checkedInAt: at, ...extra })

describe('result page phases', () => {
  it('does not ask adult companions to leave with a guardian', () => {
    const adult = s53Ticket('成年同行人', { relation: 'ADULT_COMPANION', age: 30 })
    const view = describeResult(s53Enrollment({ tickets: [adult] }), DURING)
    expect(view.notices.join(' ')).not.toContain('监护人')
  })

  it('follows the session time and the check-ins', () => {
    expect(resultPhase(s53Enrollment(), BEFORE)).toBe('UPCOMING')
    expect(resultPhase(s53Enrollment(), DURING)).toBe('IN_PROGRESS')
    expect(resultPhase(s53Enrollment({ tickets: [signed('王小禾', '2026-11-15T00:42:00Z')] }), AFTER)).toBe('COMPLETED')
    expect(resultPhase(s53Enrollment({ tickets: [s53Ticket('王小禾', { status: 'EXPIRED' })] }), AFTER)).toBe('ABSENT')
  })

  it('shows the sign-in records while it runs', () => {
    const view = describeResult(s53Enrollment({
      tickets: [signed('王小禾', '2026-11-15T00:42:00Z'), signed('王小川', '2026-11-15T00:43:00Z', { age: 9 })],
    }), DURING)
    expect(view.heroTitle).toBe('已签到 · 活动进行中')
    expect(view.heroSub).toBe('2 人都已签到，活动结束后这里显示结果记录')
    expect(view.people.map((person) => person.state)).toEqual(['08:42 已签到', '08:43 已签到'])
    expect(view.peopleNote).toBe('2 / 2 人')
    expect(view.steps.map((step) => step.kind)).toEqual(['DONE', 'DONE', 'DONE', 'CURRENT'])
    expect(view.facts[2]).toEqual({ label: '活动时间', value: '09:00–11:30', strong: false })
    expect(view.bar).toBe('NOTE')
  })

  it('shows the results of the organiser once it is over', () => {
    const result = { completion: 'COMPLETED' as const, scoreText: '5/5', certificateNote: '完赛证书现场发放', recordedAt: '2026-11-15T08:00:00Z' }
    const view = describeResult(s53Enrollment({
      tickets: [signed('王小禾', '2026-11-15T00:42:00Z', { result }), signed('王小川', '2026-11-15T00:43:00Z', {
        age: 9, result: { ...result, completion: 'INCOMPLETE' as const, scoreText: null, recordedAt: '2026-11-15T07:00:00Z' },
      })],
    }), AFTER)
    expect(view.heroTitle).toBe('活动已完成')
    expect(view.heroSub).toBe('11/15 11:30 结束 · 主办方已发布结果记录')
    expect(view.publishedLine).toBe('主办方 11/15 16:00 发布')
    expect(view.records.map((record) => [record.name, record.badge, record.stats.map((stat) => stat.value)])).toEqual([
      ['王小禾', '完成', ['完成', '5/5', '08:42']],
      ['王小川', '未完成', ['未完成', '—', '08:43']],
    ])
    expect(view.certificateNotes).toEqual(['完赛证书现场发放'])
    expect(view.showNext).toBe(true)
    expect(view.parties.map((row) => row.label)).toEqual(['主办', '收款方', '退改处理'])
  })

  it('tells someone who did not come', () => {
    const view = describeResult(s53Enrollment({ tickets: [s53Ticket('王小禾', { status: 'EXPIRED' })] }), AFTER)
    expect(view.heroTitle).toBe('未到场')
    expect(view.grey).toBe(true)
    expect(view.steps.map((step) => step.title)).toEqual(['已支付', '报名成功', '未签到', '完成'])
    expect(view.noticeTitle).toBe('费用说明')
  })

  it('shows the old and new time after a reschedule', () => {
    const view = describeResult(s53Enrollment({
      reschedule: { previousSession: { sessionId: 's0', label: '上午', startsAt: '2026-11-08T01:00:00Z' }, rescheduledAt: '2026-11-03T02:00:00Z' },
    }), BEFORE)
    expect(view.move).toEqual({ from: '11/08 上午 09:00', to: '11/15 上午 09:00' })
  })

  it('is offered on the ticket page from the start of the session or once a result is in', () => {
    expect(hasResultPage(s53Enrollment(), BEFORE)).toBe(false)
    expect(hasResultPage(s53Enrollment(), DURING)).toBe(true)
  })

  // F09: signing in opens before the start; a check-in before 09:00 does not start the activity.
  it('stays 待开始 when someone signed in before the session starts', () => {
    // 08:45 Beijing: check-in opened at 08:30, the session starts at 09:00.
    const SIGNED_IN_EARLY = Date.parse('2026-11-15T00:45:00Z')
    const enrollment = s53Enrollment({ tickets: [signed('王小禾', '2026-11-15T00:42:00Z'), s53Ticket('王小川', { age: 9 })] })
    expect(resultPhase(enrollment, SIGNED_IN_EARLY)).toBe('UPCOMING')
    const view = describeResult(enrollment, SIGNED_IN_EARLY)
    expect(view.heroTitle).toBe('已签到 · 待开始')
    expect(view.heroSub).toBe('1/2 人已签到，活动开始后这里显示结果记录')
    expect(view.steps.map((step) => step.kind)).toEqual(['DONE', 'DONE', 'DONE', 'TODO'])
    expect(view.facts.map((fact) => fact.label)).not.toContain('活动时间')
    expect(view.notices).toEqual([])
    expect(view.people.map((person) => person.state)).toEqual(['08:42 已签到', '待签到'])
    expect(view.peopleNote).toBe('1 / 2 人')
    // 退改 follows the session time, not the check-in.
    expect(view.bar).toBe('UPCOMING')
    expect(hasResultPage(enrollment, SIGNED_IN_EARLY)).toBe(true)
  })

  // F10: the money card reads like the order page: everyone signed up × unit price, what was paid,
  // and what came back after one person was refunded.
  it('keeps the original head count and paid amount, and shows the refund', () => {
    const view = describeResult(s53Enrollment({
      tickets: [
        signed('王小禾', '2026-11-15T00:42:00Z'),
        s53Ticket('王小川', { age: 9, status: 'CANCELLED', cancelledAt: '2026-11-14T02:00:00Z', refund: { status: 'SUCCEEDED', amountMinor: 12000 } }),
      ],
    }), DURING)
    expect(view.feeLine).toBe('2 人 × ¥120')
    expect(view.paidText).toBe('¥240')
    expect(view.refundText).toBe('已退款 ¥120 · 原路退回')
    expect(describeResult(s53Enrollment(), DURING).refundText).toBeNull()
  })
})
