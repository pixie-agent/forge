/**
 * 「新留资」通知邮件(生成的网站收到访客提交的数据时,提醒项目主人;docs/FORGE2.md §32)。
 *
 * **为什么它不跟界面语言走**:留资来自访客,收件人(项目主人)的界面语言在发送侧不可得
 * (users 表没有语言列),所以固定中英双语 —— 与后台加积分/赠送档位的通知同一套做法。
 * `{collections}` 是发生写入的集合名列表(最多 5 个,展示用);`{link}` 指向该项目的工作台。
 */
export const leadNotifyMsg = {
  zh: {
    subject: '「{name}」收到 {count} 条新留资',
    text:
      '你的网站「{name}」收到了 {count} 条新留资,写入的集合:{collections}。\n\n打开工作台查看:{link}\n\n不想再收到这类邮件?在 Forge 的账号设置里可以关闭。',
    html:
      '<div style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111">' +
      '<h2 style="margin:0 0 12px">「{name}」收到 {count} 条新留资</h2>' +
      '<p style="margin:0 0 12px;line-height:1.6">你的网站收到了 <strong>{count}</strong> 条新留资,写入的集合:<strong>{collections}</strong>。</p>' +
      '<p style="margin:0 0 20px"><a href="{link}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px">打开工作台查看</a></p>' +
      '<p style="margin:0;font-size:12px;color:#666;line-height:1.6">不想再收到这类邮件?在 Forge 的账号设置里可以关闭。</p>' +
      '</div>',
  },
  en: {
    subject: '{count} new lead(s) on "{name}"',
    text:
      'Your site "{name}" just received {count} new lead(s), written to collection(s): {collections}.\n\nOpen the workspace to view them: {link}\n\nYou can turn these emails off in your Forge account settings.',
    html:
      '<div style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111">' +
      '<h2 style="margin:0 0 12px">{count} new lead(s) on "{name}"</h2>' +
      '<p style="margin:0 0 12px;line-height:1.6">Your site just received <strong>{count}</strong> new lead(s), written to collection(s): <strong>{collections}</strong>.</p>' +
      '<p style="margin:0 0 20px"><a href="{link}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px">Open the workspace</a></p>' +
      '<p style="margin:0;font-size:12px;color:#666;line-height:1.6">You can turn these emails off in your Forge account settings.</p>' +
      '</div>',
  },
}
