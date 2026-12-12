/**
 * 场景页面的内容数据(中 / 英),与渲染分开:这里只放「写什么」,布局在 src/routes/seo.ts。
 *
 * 这些页面是给搜索引擎和直接访客读的**静态 HTML**:正文直接写在响应里,不依赖浏览器脚本,
 * 也不经过前端词典(AGENTS.md §6:词典是给组件用的;场景页只有中英两套,按语言各写一份)。
 *
 * 文案要求:
 *   - 针对真实的搜索意图,内容具体,不堆砌关键词;
 *   - 价格与额度必须与 src/lib/plans.ts 和 src/lib/credits.ts 的 SIGNUP_CREDITS 一致,
 *     以 GET /api/billing/plans 为准;**不写限时优惠**(优惠有截止时间,写进静态页会过期);
 *   - 精选案例的 slug / 名称取自 GET /api/showcase(2026-12-05),写死在这里,请求时不调接口。
 *     案例下线后链接会 404,需要在后台重新精选案例后同步更新这里。
 */

export type SeoLang = 'en' | 'zh'

/** 页面里的一个小节:小标题 + 说明 */
export interface ScenarioBlock {
  title: string
  body: string
}

/** 常见问题的一条 */
export interface ScenarioFaq {
  question: string
  answer: string
}

/**
 * The one FAQ entry every scenario page ends with (and that its FAQPage structured data carries): the "Built with
 * Forge" link on sites of free accounts. Written once here and appended by the renderer (src/routes/seo.ts); the
 * rule itself is in src/lib/siteBadge.ts. The wording matches `pricing.siteBadge` in web/src/lib/i18n/.
 */
export const SITE_BADGE_FAQ: Record<SeoLang, ScenarioFaq> = {
  en: {
    question: 'Does my website show a Forge link or badge?',
    answer: 'A site published from a free account shows a small “Built with Forge” link in the corner of the page. Once you have paid, the link is removed from all of your sites.',
  },
  zh: {
    question: '我的网站会显示 Forge 的链接吗?',
    answer: '免费账号发布的网站会在页面角落显示一个「由 Forge 生成」的小链接;付费后,你的所有网站都不再显示。',
  },
}

/** 一个场景页(一种语言)的全部文案 */
export interface ScenarioCopy {
  /** <title>,控制在 60 个字符左右 */
  title: string
  /** meta description(同时用作 og:description),控制在 160 个字符以内 */
  description: string
  /** <h1> */
  h1: string
  /** h1 下面的一段导语 */
  lead: string
  /** 你会得到什么 */
  benefits: ScenarioBlock[]
  /** 怎么做,按顺序 */
  steps: ScenarioBlock[]
  /** 「适合谁」:一句引导 + 列表 */
  useCases: { heading: string; items: string[] }
  /** 常见问题 */
  faq: ScenarioFaq[]
  /** 精选案例那一节的标题 */
  showcaseHeading: string
  /** 可选:需要放在正文显著位置的声明(如许可条款)。没有则不渲染 */
  notice?: { heading: string; body: string }
}

export interface Scenario {
  /** 路径标识,也是 utm_content 的值 */
  id: string
  /** 英文路径(不带语言前缀) */
  path: string
  /** 中文路径(以 /zh/ 开头) */
  zhPath: string
  en: ScenarioCopy
  zh: ScenarioCopy
  /** 页面上展示的 2 个精选案例(SHOWCASE 的键) */
  showcase: ShowcaseKey[]
}

/** 精选案例:slug 与名称取自 GET /api/showcase */
export interface ShowcaseRef {
  slug: string
  /** 英文页面用 */
  nameEn: string
  /** 中文页面用 */
  name: string
}

/** 平台地址与 GitHub 仓库 */
export const SITE_ORIGIN = 'https://app.1forgen.site'
export const GITHUB_URL = 'https://github.com/pixie-agent/forge'

/**
 * 精选案例(GET /api/showcase,2026-12-05 共 5 个)。每个场景页放 2 个:
 * 作品集类用 Folio;小店 / 本地生意用「拾雾茶事」;其余按页面主题分配。
 */
export const SHOWCASE = {
  folio: { slug: '75emd1b5', nameEn: 'Folio', name: 'Folio' },
  tea: { slug: 'l71mvc27', nameEn: 'Shiwu Tea House', name: '拾雾茶事' },
  dice: { slug: 'aas708ym', nameEn: 'Lucky Dice Shop', name: '幸运骰子铺' },
  robot: { slug: 'uf02z00r', nameEn: 'Banban Family Robot', name: '伴伴家庭机器人' },
  campus: { slug: 's8xruyv6', nameEn: 'Campus Express', name: '校园闪送' },
} satisfies Record<string, ShowcaseRef>

/** SHOWCASE 的键;Scenario.showcase 只能引用这里存在的键 */
export type ShowcaseKey = keyof typeof SHOWCASE

export const SCENARIOS: Scenario[] = [
  {
    id: 'ai-website-builder',
    path: '/ai-website-builder',
    zhPath: '/zh/ai-website-builder',
    en: {
      title: 'AI Website Builder: Describe Your Site in One Sentence | Forge',
      description:
        'Forge is an AI website builder. Describe your site in one sentence and it plans, designs and writes the code. 5 free credits when you sign up, no card needed.',
      h1: 'An AI website builder that ships a real website, not a mock-up',
      lead: 'Type what you want, for example "a landing page for a home robot, with features, reviews and a demo booking form". Forge plans the pages, designs them and writes the code, then gives you a site you can publish at once.',
      benefits: [
        { title: 'A working site in minutes', body: 'Generation takes a few minutes. When it finishes you have a preview, a conversation panel for requesting changes, and a publish button.' },
        { title: 'Full source code, not a screenshot', body: 'Every site comes with its source files. Read them, edit them by hand, or ask Forge to change them in plain language.' },
        { title: 'Publish on your own address', body: 'Publish to a free subdomain first, then connect a domain you own when you are ready.' },
        { title: 'Edit by talking', body: 'Type "make the hero darker and add a price table" and Forge updates the site while keeping the rest intact.' },
      ],
      steps: [
        { title: 'Describe', body: 'Write one or two sentences about what the site is for and what it must contain.' },
        { title: 'Review', body: 'Forge shows a plan first, then builds the pages. You can watch the progress and stop at any time; a stopped run costs nothing.' },
        { title: 'Publish', body: 'Happy with the result? Click Publish. You can keep editing after the site is live.' },
      ],
      useCases: {
        heading: 'What you can build',
        items: [
          'A product landing page with a sign-up form',
          'A portfolio that shows your work and lets people contact you',
          'A small shop or studio site with opening hours and a booking form',
          'An event page with a schedule and a registration form',
        ],
      },
      faq: [
        { question: 'Do I need to know how to code?', answer: 'No. You describe the site in plain language and Forge writes the code. If you do write code, the full source is available for you to edit.' },
        { question: 'How much does it cost?', answer: 'Signing up gives you 5 credits and does not require a card. Each generation or edit costs 1 credit. After that you can top up with a one-time pack starting at $9 for 20 credits, or switch to a monthly plan that adds credits every month.' },
        { question: 'Can I use my own domain?', answer: 'Yes. Every site can be published to a free subdomain, and a domain you own can be connected later.' },
      ],
      showcaseHeading: 'Sites built with Forge',
    },
    zh: {
      title: 'AI 建站工具:一句话描述,自动生成可上线的网站 | Forge',
      description:
        'Forge 是一款 AI 建站工具。用一句话描述你想要的网站,它负责规划页面、设计和编写代码。注册即送 5 次生成额度,无需绑定银行卡。',
      h1: '一句话描述,得到一个能直接上线的网站',
      lead: '写下你想要什么,例如「给一款家用机器人做一个落地页,包含功能介绍、用户评价和演示预约表单」。Forge 会规划页面、完成设计并编写代码,几分钟内给你一个可以发布的网站。',
      benefits: [
        { title: '几分钟得到可用的网站', body: '生成通常只需要几分钟。完成后你会看到预览、用来提修改要求的对话面板,以及一个发布按钮。' },
        { title: '拿到的是完整源码,不是截图', body: '每个网站都附带源文件。你可以阅读、手动修改,也可以用自然语言让 Forge 帮你改。' },
        { title: '发布到你自己的地址', body: '先发布到免费子域名,准备好之后再绑定你自己的域名。' },
        { title: '用对话来修改', body: '输入「把首屏调暗一点,加一个价格表」,Forge 会更新网站,其余部分保持不变。' },
      ],
      steps: [
        { title: '描述', body: '用一两句话说明网站是做什么用的、必须包含哪些内容。' },
        { title: '检查', body: 'Forge 先给出计划,再逐个生成页面。你可以随时查看进度或中止,中止的任务不扣额度。' },
        { title: '发布', body: '满意之后点击发布。网站上线后仍然可以继续修改。' },
      ],
      useCases: {
        heading: '可以做什么',
        items: ['带报名表单的产品落地页', '展示作品并提供联系方式的个人作品集', '包含营业时间和预约表单的小店或工作室官网', '包含日程安排和报名表单的活动页面'],
      },
      faq: [
        { question: '需要会写代码吗?', answer: '不需要。你用日常语言描述网站,代码由 Forge 来写。如果你会写代码,也可以直接编辑完整的源文件。' },
        { question: '收费吗?', answer: '注册即送 5 次额度,不需要绑定银行卡。每次生成或修改消耗 1 次。用完之后可以购买一次性充值包,20 次 9 美元起;也可以改为订阅月度套餐,每月自动到账额度。' },
        { question: '可以使用自己的域名吗?', answer: '可以。每个网站都能发布到免费子域名,之后也可以再绑定你自己的域名。' },
      ],
      showcaseHeading: '用 Forge 做出来的网站',
    },
    showcase: ['robot', 'campus'],
  },
  {
    id: 'website-builder-for-small-business',
    path: '/website-builder-for-small-business',
    zhPath: '/zh/website-builder-for-small-business',
    en: {
      title: 'Website Builder for Small Business: Menus, Bookings, Hours | Forge',
      description:
        'Make a website for your restaurant, salon or studio in minutes. Include your menu or price list, a booking form, opening hours and address. 5 free credits on sign-up.',
      h1: 'A website for your shop, made in an afternoon',
      lead: 'Tell Forge what your business does and what the site needs: menu or price list, booking form, opening hours, address. It builds a site your customers can actually use, one where they can check what you offer, see when you are open and send you a booking request.',
      benefits: [
        { title: 'Your menu or price list, laid out properly', body: 'Paste your menu or services into the prompt. Forge turns it into pages that are easy to read on a phone.' },
        { title: 'A booking form that saves enquiries', body: 'Ask for a booking form and Forge adds one. Submissions are stored with the site and you can read them from your workspace.' },
        { title: 'Opening hours, address and phone up front', body: 'Tell Forge when you open and where you are, and it puts this information where customers look for it.' },
        { title: 'Update it yourself in one sentence', body: 'Change a price or add a holiday notice by typing the change. You do not need to call whoever built the site.' },
      ],
      steps: [
        { title: 'List what you offer', body: 'Paste your menu, price list or service descriptions into the prompt. The more specific you are, the closer the first version is to what you want.' },
        { title: 'Add the practical details', body: 'Mention opening hours, address, phone number and whether you take bookings.' },
        { title: 'Check it on your phone, then publish', body: 'Most customers will open the site on a phone. Preview it at phone width, then click Publish.' },
      ],
      useCases: {
        heading: 'Made for local businesses',
        items: ['Restaurants and cafés', 'Hair and beauty salons', 'Tutoring and training studios', 'Repair shops and clinics'],
      },
      faq: [
        { question: 'Will the site work on a phone?', answer: 'Yes. Sites adapt to the screen size, so the menu, opening hours and booking form stay readable on a phone.' },
        { question: 'Can I change my menu or prices later?', answer: 'Yes. Open the project and type what changed, for example "add a breakfast menu" or "update the prices". Each edit costs 1 credit.' },
        { question: 'Do I need my own domain?', answer: 'No. You can publish to a free subdomain. If you already own a domain, you can connect it to your site.' },
      ],
      showcaseHeading: 'Examples of business sites',
    },
    zh: {
      title: '小店官网怎么做:菜单、预约、营业信息一次做好 | Forge',
      description:
        '几分钟内为餐厅、沙龙或工作室做好官网。把菜单或价目表、预约表单、营业时间和地址告诉 Forge,注册即送 5 次生成额度。',
      h1: '一下午,给小店做出一个能用的官网',
      lead: '告诉 Forge 你的店是做什么的、网站上需要什么:菜单或价目表、预约表单、营业时间、地址。它会做出一个顾客真正用得起来的网站,可以查看你提供什么、什么时候营业,并直接提交预约。',
      benefits: [
        { title: '菜单和价目表排版清楚', body: '把菜单或服务项目贴进描述里,Forge 会把它整理成在手机上也容易阅读的页面。' },
        { title: '预约表单帮你留住客人的需求', body: '提出需要预约表单,Forge 就会加上。客人提交的内容会保存在网站里,你可以在工作区里查看。' },
        { title: '营业时间、地址和电话放在显眼的位置', body: '告诉 Forge 你几点营业、在哪里,它会把信息放到顾客最容易找到的地方。' },
        { title: '一句话就能自己更新', body: '改价格或加一条节假日公告,只需要把改动说出来,不用再去找做网站的人。' },
      ],
      steps: [
        { title: '列出你提供的东西', body: '把菜单、价目表或服务说明贴进描述。写得越具体,第一版就越接近你想要的样子。' },
        { title: '补充实用信息', body: '写上营业时间、地址、电话,以及是否接受预约。' },
        { title: '在手机上看一遍,然后发布', body: '大部分顾客会用手机打开网站。先在手机宽度下预览,满意后点击发布。' },
      ],
      useCases: {
        heading: '适合本地生意',
        items: ['餐厅和咖啡馆', '美发和美容沙龙', '培训和辅导工作室', '维修店和诊所'],
      },
      faq: [
        { question: '网站在手机上能正常显示吗?', answer: '可以。网站会适应屏幕大小,菜单、营业时间和预约表单在手机上都清楚可读。' },
        { question: '以后能修改菜单或价格吗?', answer: '可以。打开项目,直接输入改动,例如「加一份早餐菜单」或「更新价格」。每次修改消耗 1 次额度。' },
        { question: '必须有自己的域名吗?', answer: '不必须。你可以发布到免费子域名。如果已经有域名,也可以把它绑定到你的网站。' },
      ],
      showcaseHeading: '小店网站示例',
    },
    showcase: ['tea', 'dice'],
  },
  {
    id: 'ai-portfolio-maker',
    path: '/ai-portfolio-maker',
    zhPath: '/zh/ai-portfolio-maker',
    en: {
      title: 'AI Portfolio Maker: Show Your Work and Get Inquiries | Forge',
      description:
        'Make an online portfolio with Forge. Describe your work and it builds a site with project pages, an about page and a contact form. 5 free credits on sign-up.',
      h1: 'A portfolio that shows your work the way it deserves',
      lead: 'Tell Forge what you do and which projects to feature. It builds a portfolio with a project list, a page for each project, a short bio and a contact form, so people can see your work and get in touch without leaving the site.',
      benefits: [
        { title: 'A page for each project', body: 'Describe the project, what you did and what the result was. Forge lays it out as its own page with room for images.' },
        { title: 'A clear about page', body: 'Give Forge a few lines about your background and it writes an introduction that matches the rest of the site.' },
        { title: 'A contact form, not just an email link', body: 'Visitors can send you a message straight from the site. Messages are saved with the site and you can read them later.' },
        { title: 'Your style, not a template', body: 'Say whether you want it minimal, bold or playful. Forge designs the site around your work instead of using a fixed theme.' },
      ],
      steps: [
        { title: 'Describe yourself and your work', body: 'Write a few lines about what you do, the kind of work you want more of, and two or three projects to feature.' },
        { title: 'Add the details', body: 'Add project descriptions, your background and how you want people to contact you.' },
        { title: 'Publish and share the link', body: 'Publish to a free subdomain or your own domain, then add the link to your CV and profiles.' },
      ],
      useCases: {
        heading: 'Who it is for',
        items: ['Designers and illustrators', 'Developers and data analysts', 'Photographers and video makers', 'Architects, writers and researchers'],
      },
      faq: [
        { question: 'Can I add more projects later?', answer: 'Yes. Type "add a project called ..." with a short description and Forge adds a new project page. Each edit costs 1 credit.' },
        { question: 'Can I use my own domain?', answer: 'Yes. You can publish to a free subdomain first and connect your own domain at any time.' },
        { question: 'Do I need to know how to build websites?', answer: 'No. You write about your work in plain language and Forge builds the site.' },
      ],
      showcaseHeading: 'A portfolio made with Forge',
    },
    zh: {
      title: 'AI 作品集生成:展示作品,接收合作咨询 | Forge',
      description:
        '用 Forge 制作在线作品集。描述你的作品,它会生成包含项目页、个人介绍和联系表单的网站。注册即送 5 次生成额度,无需写代码。',
      h1: '让作品自己说话的作品集网站',
      lead: '告诉 Forge 你是做什么的、想重点展示哪些项目。它会做出一个包含项目列表、每个项目单独的页面、简短的自我介绍和联系表单的作品集,访客看完作品就能直接联系你。',
      benefits: [
        { title: '每个项目一个页面', body: '描述项目背景、你负责的部分和最终成果,Forge 会把它排成一个独立的页面,并留出放图片的位置。' },
        { title: '清楚的个人介绍', body: '给 Forge 几行你的经历,它会写出一段与整站风格一致的自介文案。' },
        { title: '联系表单,而不只是一个邮箱地址', body: '访客可以直接在网站上给你留言。留言会保存在网站里,你之后可以随时查看。' },
        { title: '你的风格,而不是固定模板', body: '告诉 Forge 你想要极简、大胆还是活泼,它会围绕你的作品来设计,而不是套用固定主题。' },
      ],
      steps: [
        { title: '介绍你自己和你的作品', body: '用几句话写明你是做什么的、希望接哪类工作,以及两三个要重点展示的项目。' },
        { title: '补充细节', body: '补上项目说明、你的经历,以及希望访客通过什么方式联系你。' },
        { title: '发布并分享链接', body: '发布到免费子域名或你自己的域名,然后把链接加到简历和社交主页上。' },
      ],
      useCases: {
        heading: '适合谁',
        items: ['设计师和插画师', '开发者和数据分析师', '摄影师和视频创作者', '建筑师、写作者和研究人员'],
      },
      faq: [
        { question: '以后可以增加项目吗?', answer: '可以。输入「新增一个项目,名称是……」并附上一段简介,Forge 就会添加一个新的项目页。每次修改消耗 1 次额度。' },
        { question: '可以使用自己的域名吗?', answer: '可以。你可以先发布到免费子域名,之后随时绑定自己的域名。' },
        { question: '需要会做网站吗?', answer: '不需要。你用日常语言介绍自己的作品,网站由 Forge 来完成。' },
      ],
      showcaseHeading: '用 Forge 做的作品集',
    },
    showcase: ['folio', 'tea'],
  },
  {
    id: 'no-code-website-generator',
    path: '/no-code-website-generator',
    zhPath: '/zh/no-code-website-generator',
    en: {
      title: 'No-Code Website Generator: Plain Language In, Working Site Out | Forge',
      description:
        'Build a website without writing code. Describe what you want in everyday language and Forge writes the pages, forms and styles for you. 5 free credits on sign-up.',
      h1: 'Build a website without writing any code',
      lead: 'You explain what the site should do, in the same words you would use to a colleague. Forge turns that into pages, forms and styles. There is no editor to learn and no drag-and-drop grid to fight with.',
      benefits: [
        { title: 'Nothing to learn first', body: 'If you can write a sentence, you can make a site. There is no toolbar, no grid and no settings panel between you and the result.' },
        { title: 'Forms, galleries and maps included', body: 'Ask for a contact form, an image gallery or an embedded map and Forge adds it to the page.' },
        { title: 'Changes in one message', body: 'To change something, say what should be different. Forge finds the right place and updates it.' },
        { title: 'Still yours to edit', body: 'Prefer to tweak things yourself? The source files are available in the workspace, with a code editor.' },
      ],
      steps: [
        { title: 'Write down what you want', body: 'Describe the site and the things it must contain. Plain language is enough.' },
        { title: 'Let Forge build it', body: 'Forge plans the pages and writes the code. This usually takes a few minutes.' },
        { title: 'Ask for changes', body: 'Anything you want different, describe it in the conversation panel and Forge updates the site.' },
      ],
      useCases: {
        heading: 'Common uses',
        items: ['A website for a club, class or community group', 'A personal page with your work and links', 'A one-page site for a service you offer', 'A simple online brochure for a product'],
      },
      faq: [
        { question: 'Is it really no-code?', answer: 'Yes for building the site. Forge writes the code. You only see it if you open the code editor, and you never have to.' },
        { question: 'What if I do not like the first version?', answer: 'Tell Forge what to change. Each generation or edit costs 1 credit, and your 5 sign-up credits are enough for a first site and several rounds of changes.' },
        { question: 'How do I get the site online?', answer: 'Click Publish in the workspace. The site goes live on a free subdomain, and you can connect your own domain later.' },
      ],
      showcaseHeading: 'Sites built without code',
    },
    zh: {
      title: '不用写代码也能做网站:一句话生成完整页面 | Forge',
      description:
        '不写一行代码也能做出网站。用日常语言描述你想要什么,Forge 会替你写好页面、表单和样式。注册即送 5 次生成额度。',
      h1: '一行代码都不写,做出自己的网站',
      lead: '你用和同事沟通时一样的话说明网站要做什么,Forge 会把它变成页面、表单和样式。不需要学习编辑器,也不用和拖拽网格较劲。',
      benefits: [
        { title: '不用先学任何工具', body: '会写一句话,就能做出网站。在你和成品之间,没有工具栏、网格,也没有设置面板。' },
        { title: '表单、图库和地图都能加上', body: '需要联系表单、图片画廊或嵌入地图,直接说出来,Forge 会把它加到页面上。' },
        { title: '改动只需要一句话', body: '想改哪里,就说哪里应该怎么变。Forge 会找到对应的位置并更新。' },
        { title: '想自己动手也可以', body: '如果你更愿意自己调整,工作区里提供源文件和代码编辑器。' },
      ],
      steps: [
        { title: '写下你想要的网站', body: '说明网站是做什么的、必须包含哪些内容。用日常语言就够了。' },
        { title: '让 Forge 来做', body: 'Forge 会规划页面并编写代码,通常需要几分钟。' },
        { title: '提出修改', body: '哪里不满意,在对话面板里说明,Forge 就会更新网站。' },
      ],
      useCases: {
        heading: '常见用法',
        items: ['社团、课程或社区组织的网站', '放作品和链接的个人主页', '为一项服务做的单页介绍', '简单的产品宣传页'],
      },
      faq: [
        { question: '真的完全不用写代码吗?', answer: '做网站时完全不用。代码由 Forge 来写。只有当你主动打开代码编辑器时才会看到它,而你并不需要这样做。' },
        { question: '第一版不满意怎么办?', answer: '告诉 Forge 要改什么。每次生成或修改消耗 1 次额度,注册赠送的 5 次足够做出第一个网站并修改几轮。' },
        { question: '网站怎么上线?', answer: '在工作区点击发布。网站会先上线到免费子域名,之后可以再绑定你自己的域名。' },
      ],
      showcaseHeading: '不写代码做出来的网站',
    },
    showcase: ['campus', 'robot'],
  },
  {
    id: 'landing-page-generator',
    path: '/landing-page-generator',
    zhPath: '/zh/landing-page-generator',
    en: {
      title: 'Landing Page Generator for Products and Events | Forge',
      description:
        'Need a landing page for a launch or an event? Tell Forge what it is for and it builds the page with a sign-up form and a clear call to action. 5 free credits on sign-up.',
      h1: 'A landing page for your next launch, ready before the coffee is cold',
      lead: 'Describe the product or event and what you want visitors to do: sign up, register, request a demo or buy a ticket. Forge writes the copy, lays out the sections and adds the form, so you can start collecting sign-ups the same day.',
      benefits: [
        { title: 'Written around one goal', body: 'Every landing page needs a single action. Tell Forge which one, and it keeps the headline, the sections and the button pointed at it.' },
        { title: 'The sections a launch needs', body: 'A headline, a short explanation of the offer, features or highlights, social proof and a call to action. Forge asks what your product is and puts these together.' },
        { title: 'A sign-up form from the start', body: 'The form is part of the page, not an afterthought. Each submission is saved and you can export the list from your workspace.' },
        { title: 'A different page for every audience', body: 'Make a version for each campaign or language. They are separate projects, so you can test one against the other.' },
      ],
      steps: [
        { title: 'Say what you are launching', body: 'Name the product or event, who it is for and the one thing you want visitors to do.' },
        { title: 'Add the proof', body: 'Mention reviews, numbers or speakers you want to show. Forge works them into the page.' },
        { title: 'Publish and share', body: 'Publish to a free subdomain or your own domain, then use the link in your campaign.' },
      ],
      useCases: {
        heading: 'Good for',
        items: ['A product or feature launch', 'A conference, meetup or workshop', 'A waitlist before a release', 'A course or a limited-time offer'],
      },
      faq: [
        { question: 'Can I run several versions of the same page?', answer: 'Yes. Each version is its own project with its own address, so you can send different audiences to different pages.' },
        { question: 'Where do sign-ups go?', answer: 'They are saved with the site. Open the project in Forge to see the list.' },
        { question: 'How quickly can it be live?', answer: 'Most people go from a description to a published page in under an hour, including a round or two of changes.' },
      ],
      showcaseHeading: 'Landing pages made with Forge',
    },
    zh: {
      title: '落地页生成器:产品发布、活动报名一页搞定 | Forge',
      description:
        '为产品发布或活动做一个落地页。告诉 Forge 页面是做什么用的,它会写好文案、排好版式并加上报名表单。注册即送 5 次生成额度。',
      h1: '给下一次发布做一个落地页,一杯咖啡的时间就够',
      lead: '描述你的产品或活动,以及希望访客做什么:注册、报名、预约演示或购票。Forge 会写好文案、排好各个版块并加上表单,让你当天就能开始收集报名信息。',
      benefits: [
        { title: '围绕一个目标来写', body: '每个落地页都需要一个明确的动作。告诉 Forge 这个动作是什么,它会让标题、版块和按钮都朝着它去。' },
        { title: '发布所需的版块都齐了', body: '主标题、简短的价值说明、功能或亮点、用户评价,以及行动号召。Forge 会根据你的产品把这些组织起来。' },
        { title: '一开始就带报名表单', body: '表单是页面的一部分,而不是事后补上的。每一条提交都会保存下来,你可以在工作区里查看名单。' },
        { title: '为不同的受众做不同的页面', body: '每个活动或语言各做一版。它们是独立的项目,可以互相做对比测试。' },
      ],
      steps: [
        { title: '说明你要发布什么', body: '写出产品或活动的名称、面向谁,以及希望访客完成的那一件事。' },
        { title: '提供有说服力的材料', body: '写上你想展示的评价、数据或嘉宾,Forge 会把它们安排到页面里。' },
        { title: '发布并分享', body: '发布到免费子域名或你自己的域名,然后把链接用到你的推广活动里。' },
      ],
      useCases: {
        heading: '适用于',
        items: ['产品或新功能发布', '大会、聚会或工作坊', '正式上线前的等待名单', '课程或限时活动'],
      },
      faq: [
        { question: '同一个页面可以做几个版本吗?', answer: '可以。每个版本都是一个独立的项目,有各自的地址,你可以把不同的受众引导到不同的页面。' },
        { question: '报名信息在哪里看?', answer: '报名信息会保存在网站里。在 Forge 中打开这个项目,就可以查看名单。' },
        { question: '多久能上线?', answer: '大多数人从写下描述到页面发布不超过一小时,其中包括一到两轮修改。' },
      ],
      showcaseHeading: '用 Forge 做的落地页',
    },
    showcase: ['robot', 'dice'],
  },
  {
    id: 'open-source-ai-website-builder',
    path: '/open-source-ai-website-builder',
    zhPath: '/zh/open-source-ai-website-builder',
    en: {
      title: 'Source-Available AI Website Builder You Can Self-Host | Forge',
      description:
        'Forge is an AI website builder whose source code is public on GitHub. Read how it works, run it yourself or use the hosted version. Free for non-commercial use.',
      h1: 'An AI website builder you can read, run and change',
      lead: 'Most AI website builders are a black box. Forge is not: the source code for the platform and for the coding agent that builds your site is public on GitHub. You can read it, run it on your own infrastructure and adapt it for non-commercial projects, or simply use the hosted version.',
      benefits: [
        { title: 'See how your site is built', body: 'The agent that plans, designs and writes your site is in the repository, together with its prompts. Nothing about the process is hidden.' },
        { title: 'Run it yourself', body: 'The README explains how to run Forge locally with Cloudflare Workers and your own model endpoint, so your data stays with you.' },
        { title: 'Change it for your own projects', body: 'The platform code is available for non-commercial use under the PolyForm Noncommercial License. The template used for generated sites is Apache-2.0.' },
        { title: 'Or just use the hosted version', body: 'You do not have to install anything. Sign up online, get 5 free credits and start with a sentence.' },
      ],
      steps: [
        { title: 'Read the code', body: 'The repository on GitHub holds the Worker, the web app and the agent. Start with the README for an overview.' },
        { title: 'Run it locally', body: 'Follow the self-hosting guide in the README. You need Node.js, a Cloudflare account and a model API key.' },
        { title: 'Use it your way', body: 'Keep using your own deployment, or switch to the hosted version when you would rather not maintain it.' },
      ],
      useCases: {
        heading: 'Who reads the code',
        items: ['Developers who want to see how an AI website builder works before trusting it with a project', 'Teams evaluating AI coding agents and looking for a working example to run', 'People who prefer to self-host their tools and keep their data on their own infrastructure'],
      },
      faq: [
        { question: 'Is Forge open source?', answer: 'The source code is public and free to use for non-commercial purposes under the PolyForm Noncommercial License. It is not licensed for commercial use without a separate agreement, so it is more accurate to call it source-available.' },
        { question: 'Can I host Forge for my clients?', answer: 'Not under the non-commercial licence. Offering it as a paid service, including for clients, requires a commercial licence from the maintainers.' },
        { question: 'Where is the repository?', answer: 'The code is at github.com/pixie-agent/forge, with a README covering local setup and self-hosting.' },
      ],
      notice: {
        heading: 'About the licence',
        body: 'Forge is source-available, not open source in the sense of the Open Source Initiative. The platform code is published under the PolyForm Noncommercial License 1.0.0, which allows free non-commercial use, study and modification. Commercial use, paid integrations and hosted services require a separate commercial licence. The template that generated sites are built from is Apache-2.0.',
      },
      showcaseHeading: 'Sites built with Forge',
    },
    zh: {
      title: '源码公开的 AI 建站工具,可以自己部署 | Forge',
      description:
        'Forge 是一个源码公开的 AI 建站工具,代码托管在 GitHub。可以了解它的实现、自己部署,或直接使用在线版本。非商业用途可免费使用。',
      h1: '一个可以读代码、自己运行、自己修改的 AI 建站工具',
      lead: '大多数 AI 建站工具是个黑盒,Forge 不是:平台本身,以及负责搭建网站的编码代理,源代码都公开在 GitHub 上。你可以阅读它、在自己的服务器上运行、为非商业项目做修改,或者直接使用在线版本。',
      benefits: [
        { title: '看得到网站是怎么做出来的', body: '负责规划、设计并编写网站的代理就在仓库里,提示词也一并公开。整个过程没有隐藏的部分。' },
        { title: '可以自己运行', body: 'README 说明了如何用 Cloudflare Workers 和你自己的模型接口在本地运行 Forge,数据掌握在你自己手里。' },
        { title: '可以为自己的项目修改', body: '平台代码采用 PolyForm Noncommercial 许可证,可供非商业使用。生成网站所用的模板采用 Apache-2.0 许可证。' },
        { title: '也可以只用在线版本', body: '你不必安装任何东西。在线注册即送 5 次额度,写下想法就可以开始。' },
      ],
      steps: [
        { title: '阅读代码', body: 'GitHub 上的仓库包含 Worker、网页应用和代理。可以先从 README 了解整体结构。' },
        { title: '在本地运行', body: '按照 README 中的自托管说明操作。你需要 Node.js、一个 Cloudflare 账号和一个模型接口密钥。' },
        { title: '按自己的方式使用', body: '继续使用自己的部署,或者在不想维护的时候切换到在线版本。' },
      ],
      useCases: {
        heading: '谁会想读这些代码',
        items: ['想先弄清楚 AI 建站工具如何工作,再放心交给它做项目的开发者', '正在评估 AI 编码代理、希望有一个能跑起来的实例的团队', '更愿意自行托管工具、把数据留在自己服务器上的使用者'],
      },
      faq: [
        { question: 'Forge 是开源的吗?', answer: '源代码是公开的,并根据 PolyForm Noncommercial 许可证免费提供给非商业用途使用。未经另行授权,它不授权商业使用,所以更准确的说法是「源码公开」。' },
        { question: '我可以为我的客户托管 Forge 吗?', answer: '在非商业许可下不可以。将它作为付费服务提供(包括为客户提供的托管)需要维护方授予商业许可。' },
        { question: '代码仓库在哪里?', answer: '代码位于 github.com/pixie-agent/forge,README 中包含本地运行和自托管的说明。' },
      ],
      notice: {
        heading: '关于许可证',
        body: 'Forge 是「源码公开」的软件,并不符合开放源代码促进会(OSI)对开源的定义。平台代码采用 PolyForm Noncommercial License 1.0.0 发布,允许免费用于非商业用途,可以学习和修改。商业使用、付费集成和托管服务需要另外取得商业授权。生成网站所使用的模板采用 Apache-2.0 许可证。',
      },
      showcaseHeading: '用 Forge 做出来的网站',
    },
    showcase: ['folio', 'campus'],
  },
]

/**
 * 按请求路径找场景页;找不到返回 null。
 * 英文路径不带语言前缀(/ai-website-builder),中文路径以 /zh/ 开头(/zh/ai-website-builder)。
 * 路径不区分大小写,末尾斜杠可有可无。
 */
export function findScenario(path: string): { scenario: Scenario; lang: SeoLang } | null {
  const clean = path.replace(/\/+$/, '').toLowerCase()
  for (const scenario of SCENARIOS) {
    if (clean === scenario.path) return { scenario, lang: 'en' }
    if (clean === scenario.zhPath) return { scenario, lang: 'zh' }
  }
  return null
}
