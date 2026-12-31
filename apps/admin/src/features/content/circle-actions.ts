import { ElMessageBox } from 'element-plus'
import { confirmAction } from '@/core/ui/feedback'
import type { Author, Category, Command, Post, PostAction, Report } from './circle-api'

type Execute = (command: Command, title: string) => Promise<void>

async function ask(title: string, message: string, limit = 300, initial = '') {
  try {
    const response = await ElMessageBox.prompt(message, title, {
      inputType: limit > 16 ? 'textarea' : 'text', inputValue: initial,
      inputValidator: value => (!!value?.trim() && value.trim().length <= limit) || '请输入 1 至 ' + limit + ' 个字',
      confirmButtonText: '确认', cancelButtonText: '取消',
    })
    return response.value.trim()
  } catch { return '' }
}

export function circleActions(execute: Execute) {
  async function moderate(row: Post, action: PostAction) {
    const value = action === 'PIN' ? !row.pinned : action === 'RECOMMEND' ? !row.recommended : undefined
    const label = {
      APPROVE: row.status === 'PENDING' ? '审核通过并发布' : '重新上架', REJECT: '驳回', HIDE: '下架',
      PIN: value ? '置顶' : '取消置顶', RECOMMEND: value ? '推荐' : '取消推荐',
    }[action]
    let reason
    if (action === 'REJECT' || action === 'HIDE') {
      reason = await ask(label + '帖子', '请填写给作者的原因，便于修改或申诉。')
      if (!reason) return
    } else {
      const message = action === 'APPROVE' ? '确认已核对正文及全部附件，发布后可在飞行圈查看。'
        : '确认对「' + row.title + '」执行' + label + '？'
      if (!await confirmAction({ title: label, message })) return
    }
    await execute({ action, id: row.id, version: row.version, value, reason }, label)
  }

  async function restrict(user: Author) {
    const title = user.banned ? '解除禁言' : '禁言'
    let reason
    if (user.banned) {
      if (!await confirmAction({ title, message: '允许「' + user.name + '」重新发言？' })) return
    } else {
      reason = await ask('禁言「' + user.name + '」', '请描述违规行为及禁言原因。禁言仅适用于飞行圈。')
      if (!reason) return
    }
    await execute({ id: user.userId, version: user.version, action: 'BAN', value: !user.banned, reason }, title)
  }

  async function hide(id: string, version: number, hidden: boolean, body: string) {
    const title = hidden ? '恢复评论' : '隐藏评论'
    if (!await confirmAction({ title, message: body, danger: !hidden })) return
    await execute({ id, version, action: 'HIDE_COMMENT', value: !hidden }, title)
  }

  async function resolve(report: Report) {
    const reason = await ask('完成举报处理', '请先处理违规内容或账号，再填写处理结果。未发现违规时请注明原因。')
    if (reason) await execute({ id: report.id, version: report.version, action: 'RESOLVE', reason }, '处理举报')
  }

  async function change(category: Category, rename = false) {
    let label = category.label
    if (rename) {
      label = await ask('修改分类名称', '新名称将同步至飞行圈和发布入口。', 16, label)
      if (!label || label === category.label) return
    } else {
      const action = category.enabled ? '停用' : '启用'
      if (!await confirmAction({ title: '分类管理', message: '确认' + action + '「' + label + '」？' })) return
    }
    await execute({ id: category.code, version: category.version, action: 'CATEGORY', label,
      value: rename ? category.enabled : !category.enabled }, '更新分类')
  }
  return { moderate, restrict, hide, resolve, change }
}
