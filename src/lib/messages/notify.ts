/**
 * 任务结束通知邮件(11 种语言)。
 *
 * 与 `grant.ts`(中英拼贴)不同:这里的语言是任务 payload 里**发起时的 lang**(见 lib/i18n.ts),
 * 所以每种语言单独一份,不拼贴。
 *
 * HTML 只由下面的 layout 函数拼一次:各语言只提供标签与句子,结构、样式、{占位符}
 * 对所有语言完全一致 —— 不可能某一种语言漏掉 {link} 或标签闭合错误。
 * 占位符:{name} 项目名;{prompt} 本次需求(截断);{link} 打开项目的链接;
 *         {minutes} 实际耗时(分钟);{reason} 失败原因(仅 failed)
 */

export type NotifyStatus = 'succeeded' | 'failed' | 'cancelled'

export interface NotifyStrings {
  subject: Record<NotifyStatus, string>
  /** HTML 正文的大标题(不含标点) */
  heading: Record<NotifyStatus, string>
  /** 正文首句(不含「耗时」),例如 "Your task has completed" */
  lead: Record<NotifyStatus, string>
  /** 首句与「耗时」之间的分隔:CJK 为空串,拉丁/西里尔为单个空格(显式给出,不藏进值里) */
  leadSep: string
  request: string
  reason: string
  minutes: string
  /** 项目未命名时的称呼 */
  untitled: string
  /** 正文里的项目行,含 {name},例如 "Project: {name}" */
  project: string
  /** 纯文本正文里「打开项目:」那行的引导语 */
  openProject: string
  button: string
  footer: Record<NotifyStatus, string>
}

const LAYOUT = {
  wrap: (body: string) =>
    '<div style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111">' +
    body +
    '</div>',
  h2: (t: string) => `<h2 style="margin:0 0 12px">${t}</h2>`,
  project: (t: string) => `<p style="margin:0 0 4px;font-size:14px;color:#111;line-height:1.5">${t}</p>`,
  p: (t: string) => `<p style="margin:0 0 12px;line-height:1.6">${t}</p>`,
  small: (t: string) => `<p style="margin:0 0 16px;font-size:13px;color:#555;line-height:1.6">${t}</p>`,
  smallTight: (t: string) => `<p style="margin:0 0 6px;font-size:13px;color:#555;line-height:1.6">${t}</p>`,
  button: (label: string) =>
    `<p style="margin:0 0 20px"><a href="{link}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px">${label}</a></p>`,
  foot: (t: string) => `<p style="margin:0;font-size:12px;color:#666;line-height:1.6">${t}</p>`,
}

const en: NotifyStrings = {
  subject: {
    succeeded: 'Forge: "{name}" is ready',
    failed: 'Forge: "{name}" failed',
    cancelled: 'Forge: "{name}" was stopped',
  },
  lead: {
    succeeded: 'Your task has completed',
    failed: 'Your task could not be completed',
    cancelled: 'Your task was stopped',
  },
  leadSep: ' ',
  heading: {
    succeeded: 'Task completed',
    failed: 'Task failed',
    cancelled: 'Task stopped',
  },
  untitled: 'Untitled project',
  project: 'Project: {name}',
  openProject: 'Open the project to see the result:',
  request: 'Request: {prompt}',
  reason: 'Reason: {reason}',
  minutes: '(about {minutes} min)',
  button: 'View project',
  footer: {
    succeeded: "Don't want these notifications? Turn them off in Account settings.",
    failed: 'Failed tasks are not charged.',
    cancelled: 'Stopped tasks are not charged.',
  },
}

const zh: NotifyStrings = {
  subject: {
    succeeded: 'Forge:「{name}」已生成完毕',
    failed: 'Forge:「{name}」任务失败',
    cancelled: 'Forge:「{name}」已停止',
  },
  lead: {
    succeeded: '你的任务已完成',
    failed: '你的任务未能完成',
    cancelled: '你的任务已被停止',
  },
  leadSep: '',
  heading: {
    succeeded: '任务已完成',
    failed: '任务失败',
    cancelled: '任务已停止',
  },
  untitled: '未命名项目',
  project: '项目:{name}',
  openProject: '打开项目查看结果:',
  request: '需求:{prompt}',
  reason: '原因:{reason}',
  minutes: '(耗时约 {minutes} 分钟)',
  button: '查看项目',
  footer: {
    succeeded: '不想再收到这类通知?可以在「账号设置」里关闭。',
    failed: '失败的任务不扣积分。',
    cancelled: '停止的任务不扣积分。',
  },
}

const ja: NotifyStrings = {
  subject: {
    succeeded: 'Forge:「{name}」が完成しました',
    failed: 'Forge:「{name}」が失敗しました',
    cancelled: 'Forge:「{name}」が停止されました',
  },
  lead: {
    succeeded: 'タスクが完了しました',
    failed: 'タスクを完了できませんでした',
    cancelled: 'タスクは停止されました',
  },
  leadSep: '',
  heading: {
    succeeded: 'タスク完了',
    failed: 'タスク失敗',
    cancelled: 'タスク停止',
  },
  untitled: '無題のプロジェクト',
  project: 'プロジェクト:{name}',
  openProject: 'プロジェクトを開いて結果を確認:',
  request: '依頼内容:{prompt}',
  reason: '理由:{reason}',
  minutes: '(約 {minutes} 分)',
  button: 'プロジェクトを開く',
  footer: {
    succeeded: 'この通知が不要な場合は、アカウント設定からオフにできます。',
    failed: '失敗したタスクは課金されません。',
    cancelled: '停止されたタスクは課金されません。',
  },
}

const ko: NotifyStrings = {
  subject: {
    succeeded: 'Forge: 「{name}」 생성 완료',
    failed: 'Forge: 「{name}」 작업 실패',
    cancelled: 'Forge: 「{name}」 작업 중지됨',
  },
  lead: {
    succeeded: '작업이 완료되었습니다',
    failed: '작업을 완료하지 못했습니다',
    cancelled: '작업이 중지되었습니다',
  },
  leadSep: '',
  heading: {
    succeeded: '작업 완료',
    failed: '작업 실패',
    cancelled: '작업 중지',
  },
  untitled: '이름 없는 프로젝트',
  project: '프로젝트: {name}',
  openProject: '프로젝트를 열어 결과를 확인하세요:',
  request: '요청: {prompt}',
  reason: '사유: {reason}',
  minutes: '(약 {minutes}분 소요)',
  button: '프로젝트 열기',
  footer: {
    succeeded: '이 알림이 필요 없다면 계정 설정에서 끌 수 있습니다.',
    failed: '실패한 작업은 크레딧이 차감되지 않습니다.',
    cancelled: '중지된 작업은 크레딧이 차감되지 않습니다.',
  },
}

const ru: NotifyStrings = {
  subject: {
    succeeded: 'Forge: «{name}» готов',
    failed: 'Forge: задача «{name}» не выполнена',
    cancelled: 'Forge: «{name}» остановлена',
  },
  lead: {
    succeeded: 'Задача выполнена',
    failed: 'Не удалось завершить задачу',
    cancelled: 'Задача остановлена',
  },
  leadSep: ' ',
  heading: {
    succeeded: 'Задача завершена',
    failed: 'Задача не выполнена',
    cancelled: 'Задача остановлена',
  },
  untitled: 'Проект без названия',
  project: 'Проект: {name}',
  openProject: 'Откройте проект, чтобы увидеть результат:',
  request: 'Запрос: {prompt}',
  reason: 'Причина: {reason}',
  minutes: '(около {minutes} мин)',
  button: 'Открыть проект',
  footer: {
    succeeded: 'Не хотите получать такие уведомления? Отключите их в настройках аккаунта.',
    failed: 'За невыполненные задачи кредиты не списываются.',
    cancelled: 'За остановленные задачи кредиты не списываются.',
  },
}

const es: NotifyStrings = {
  subject: {
    succeeded: 'Forge: «{name}» está listo',
    failed: 'Forge: la tarea «{name}» falló',
    cancelled: 'Forge: «{name}» se detuvo',
  },
  lead: {
    succeeded: 'Tu tarea se ha completado',
    failed: 'Tu tarea no se pudo completar',
    cancelled: 'Tu tarea se detuvo',
  },
  leadSep: ' ',
  heading: {
    succeeded: 'Tarea completada',
    failed: 'Tarea fallida',
    cancelled: 'Tarea detenida',
  },
  untitled: 'Proyecto sin nombre',
  project: 'Proyecto: {name}',
  openProject: 'Abre el proyecto para ver el resultado:',
  request: 'Solicitud: {prompt}',
  reason: 'Motivo: {reason}',
  minutes: '(unos {minutes} min)',
  button: 'Ver proyecto',
  footer: {
    succeeded: 'Si no quieres recibir estas notificaciones, desactívalas en la configuración de la cuenta.',
    failed: 'Las tareas fallidas no consumen créditos.',
    cancelled: 'Las tareas detenidas no consumen créditos.',
  },
}

const fr: NotifyStrings = {
  subject: {
    succeeded: 'Forge : « {name} » est prêt',
    failed: 'Forge : la tâche « {name} » a échoué',
    cancelled: 'Forge : « {name} » a été arrêtée',
  },
  lead: {
    succeeded: 'Votre tâche est terminée',
    failed: 'Votre tâche n’a pas pu être terminée',
    cancelled: 'Votre tâche a été arrêtée',
  },
  leadSep: ' ',
  heading: {
    succeeded: 'Tâche terminée',
    failed: 'Tâche échouée',
    cancelled: 'Tâche arrêtée',
  },
  untitled: 'Projet sans titre',
  project: 'Projet : {name}',
  openProject: 'Ouvrez le projet pour voir le résultat :',
  request: 'Demande : {prompt}',
  reason: 'Motif : {reason}',
  minutes: '(environ {minutes} min)',
  button: 'Voir le projet',
  footer: {
    succeeded: 'Vous ne voulez plus recevoir ces notifications ? Désactivez-les dans les paramètres du compte.',
    failed: 'Les tâches échouées ne sont pas facturées.',
    cancelled: 'Les tâches arrêtées ne sont pas facturées.',
  },
}

const de: NotifyStrings = {
  subject: {
    succeeded: 'Forge: „{name}“ ist fertig',
    failed: 'Forge: Aufgabe „{name}“ fehlgeschlagen',
    cancelled: 'Forge: „{name}“ wurde gestoppt',
  },
  lead: {
    succeeded: 'Ihre Aufgabe wurde abgeschlossen',
    failed: 'Ihre Aufgabe konnte nicht abgeschlossen werden',
    cancelled: 'Ihre Aufgabe wurde gestoppt',
  },
  leadSep: ' ',
  heading: {
    succeeded: 'Aufgabe abgeschlossen',
    failed: 'Aufgabe fehlgeschlagen',
    cancelled: 'Aufgabe gestoppt',
  },
  untitled: 'Unbenanntes Projekt',
  project: 'Projekt: {name}',
  openProject: 'Öffnen Sie das Projekt, um das Ergebnis anzusehen:',
  request: 'Anfrage: {prompt}',
  reason: 'Grund: {reason}',
  minutes: '(ca. {minutes} Min.)',
  button: 'Projekt öffnen',
  footer: {
    succeeded: 'Diese Benachrichtigungen möchten Sie nicht mehr erhalten? Deaktivieren Sie sie in den Kontoeinstellungen.',
    failed: 'Fehlgeschlagene Aufgaben werden nicht berechnet.',
    cancelled: 'Gestoppte Aufgaben werden nicht berechnet.',
  },
}

const it: NotifyStrings = {
  subject: {
    succeeded: 'Forge: «{name}» è pronto',
    failed: 'Forge: l’attività «{name}» non è riuscita',
    cancelled: 'Forge: «{name}» è stata interrotta',
  },
  lead: {
    succeeded: 'La tua attività è stata completata',
    failed: 'Impossibile completare l’attività',
    cancelled: 'La tua attività è stata interrotta',
  },
  leadSep: ' ',
  heading: {
    succeeded: 'Attività completata',
    failed: 'Attività non riuscita',
    cancelled: 'Attività interrotta',
  },
  untitled: 'Progetto senza nome',
  project: 'Progetto: {name}',
  openProject: 'Apri il progetto per vedere il risultato:',
  request: 'Richiesta: {prompt}',
  reason: 'Motivo: {reason}',
  minutes: '(circa {minutes} min)',
  button: 'Apri il progetto',
  footer: {
    succeeded: 'Non vuoi più ricevere queste notifiche? Disattivale nelle impostazioni dell’account.',
    failed: 'Le attività non riuscite non vengono addebitate.',
    cancelled: 'Le attività interrotte non vengono addebitate.',
  },
}

const pt: NotifyStrings = {
  subject: {
    succeeded: 'Forge: «{name}» está pronto',
    failed: 'Forge: a tarefa «{name}» falhou',
    cancelled: 'Forge: «{name}» foi interrompida',
  },
  lead: {
    succeeded: 'Sua tarefa foi concluída',
    failed: 'Não foi possível concluir sua tarefa',
    cancelled: 'Sua tarefa foi interrompida',
  },
  leadSep: ' ',
  heading: {
    succeeded: 'Tarefa concluída',
    failed: 'Tarefa falhou',
    cancelled: 'Tarefa interrompida',
  },
  untitled: 'Projeto sem nome',
  project: 'Projeto: {name}',
  openProject: 'Abra o projeto para ver o resultado:',
  request: 'Solicitação: {prompt}',
  reason: 'Motivo: {reason}',
  minutes: '(cerca de {minutes} min)',
  button: 'Ver projeto',
  footer: {
    succeeded: 'Não quer receber estas notificações? Desative-as nas configurações da conta.',
    failed: 'Tarefas que falharam não são cobradas.',
    cancelled: 'Tarefas interrompidas não são cobradas.',
  },
}

const nl: NotifyStrings = {
  subject: {
    succeeded: 'Forge: ‘{name}’ is klaar',
    failed: 'Forge: taak ‘{name}’ is mislukt',
    cancelled: 'Forge: ‘{name}’ is gestopt',
  },
  lead: {
    succeeded: 'Je taak is voltooid',
    failed: 'Je taak kon niet worden voltooid',
    cancelled: 'Je taak is gestopt',
  },
  leadSep: ' ',
  heading: {
    succeeded: 'Taak voltooid',
    failed: 'Taak mislukt',
    cancelled: 'Taak gestopt',
  },
  untitled: 'Naamloos project',
  project: 'Project: {name}',
  openProject: 'Open het project om het resultaat te bekijken:',
  request: 'Verzoek: {prompt}',
  reason: 'Reden: {reason}',
  minutes: '(circa {minutes} min)',
  button: 'Project openen',
  footer: {
    succeeded: 'Wil je deze meldingen niet meer ontvangen? Zet ze uit in de accountinstellingen.',
    failed: 'Mislukte taken worden niet in rekening gebracht.',
    cancelled: 'Gestopte taken worden niet in rekening gebracht.',
  },
}

export const NOTIFY: Partial<Record<string, NotifyStrings>> = { en, zh, ja, ko, ru, es, fr, de, it, pt, nl }

type Vars = { name: string; prompt: string; link: string; minutes: number; reason: string }

/**
 * 变量值进 HTML 前必须转义:项目名是用户输入,需求是用户原文,失败原因来自 agent / 巡检文案。
 * 模板里的标签与句子是可信常量,不走这里。
 */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function fill(text: string, v: Vars, html: boolean): string {
  // 同一条模板里各占位符只出现一次,但按「替换值里不含占位符」的前提顺序替换是安全的:
  // 转义后的值不会引入新的 {xxx},所以不存在二次替换。
  const val = html ? escapeHtml : (x: string) => x
  return text
    .replace(/\{name\}/g, () => val(v.name))
    .replace(/\{prompt\}/g, () => val(v.prompt))
    .replace(/\{reason\}/g, () => val(v.reason))
    .replace(/\{link\}/g, () => val(v.link))
    .replace(/\{minutes\}/g, () => String(v.minutes))
}

/** 邮件里显示的项目名:为空(尚未命名的新项目)时回落成通用称呼 */
function displayName(s: NotifyStrings, name: string): string {
  return name || s.untitled
}

export function notifySubject(lang: string, status: NotifyStatus, v: Vars): string {
  const s = NOTIFY[lang] ?? en
  return fill(s.subject[status], { ...v, name: displayName(s, v.name) }, false)
}

/** 纯文本正文(邮件客户端不支持 HTML 时的回退) */
export function notifyText(lang: string, status: NotifyStatus, v: Vars): string {
  const s = NOTIFY[lang] ?? en
  const vv = { ...v, name: displayName(s, v.name) }
  const lines = [s.project, `${s.lead[status]}${s.leadSep}${s.minutes}`, '', s.request, '']
  if (status === 'failed') lines.push(s.reason, '')
  lines.push(s.openProject, v.link, '', s.footer[status])
  return fill(lines.join('\n'), vv, false)
}

/** HTML 正文:结构对所有语言完全一致,只有标签/句子随语言变 */
export function notifyHtml(lang: string, status: NotifyStatus, v: Vars): string {
  const s = NOTIFY[lang] ?? en
  const vv = { ...v, name: displayName(s, v.name) }
  let body = LAYOUT.h2(s.heading[status])
  body += LAYOUT.project(s.project) + LAYOUT.p(`${s.lead[status]}${s.leadSep}${s.minutes}`)
  body += LAYOUT.small(s.request)
  if (status === 'failed') body += LAYOUT.smallTight(s.reason)
  body += LAYOUT.button(s.button) + LAYOUT.foot(s.footer[status])
  return LAYOUT.wrap(fill(body, vv, true))
}
