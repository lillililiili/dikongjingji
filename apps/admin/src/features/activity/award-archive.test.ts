// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { AwardArchive, workbookParts } from './award-archive'

const sheet = 'xl/worksheets/sheet1.xml'

describe('批量出证工作簿', () => {
  it('只读取模板工作表和共享文本，保留中文', async () => {
    const zip = new AwardArchive()
    zip.add(sheet, '<sheetData>无人机飞行</sheetData>')
    zip.add('xl/sharedStrings.xml', new Blob(['<s>奖项</s>']))
    zip.add('xl/worksheets/sheet2.xml', '其他表')
    zip.add('无关.pdf', new Uint8Array([0, 1]))
    const files = workbookParts(await (await zip.blob()).arrayBuffer())
    expect([...files.keys()]).toEqual([sheet, 'xl/sharedStrings.xml'])
    await expect(files.get(sheet)!()).resolves.toContain('无人机飞行')
    await expect(files.get('xl/sharedStrings.xml')!()).resolves.toContain('奖项')
  })

  it('拒绝损坏的表格和截断的目录', async () => {
    const zip = new AwardArchive()
    zip.add(sheet, '<sheetData/>')
    const data = await (await zip.blob()).arrayBuffer()
    new Uint8Array(data)[30 + sheet.length] = 0
    await expect(workbookParts(data).get(sheet)!()).rejects.toThrow('Excel')
    expect(() => workbookParts(data.slice(0, -10))).toThrow()
  })

  it('单张表格超过上限时停止解包', async () => {
    const zip = new AwardArchive()
    zip.add(sheet, new Uint8Array(4_000_001))
    const data = await (await zip.blob()).arrayBuffer()
    await expect(workbookParts(data).get(sheet)!()).rejects.toThrow('4 MB')
  })
})
