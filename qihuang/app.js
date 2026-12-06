/* 岐黄 · 中医术语查证与对话 —— 应用逻辑
 * 数据：TERMS（来自 data.js，由 Result_Finial.csv 生成，8975 条，本文件不修改其内容）
 * 来源字段：who / pmph（内部草案）/ wfcms；空值保留事实，显示"本数据无记录"
 * 聊天：多轮对话，后续提问带上本轮历史；来源记录与模型生成内容严格分区
 * 密钥：仅存于用户浏览器 localStorage，不写入源码；仅用户主动发送时随该次请求发往其自填的 API 地址
 */
(function () {
  "use strict";

  /* ---------- 工具 ---------- */
  function normalizePinyin(str) {
    return str
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "") // 去声调符号
      .replace(/[\s'’·-]/g, "");
  }
  function hasCJK(str) { return /[\u4e00-\u9fff]/.test(str); }
  function $(id) { return document.getElementById(id); }

  /* ---------- 状态 ---------- */
  var state = {
    lang: localStorage.getItem("qh_lang") || "zh",
    theme: localStorage.getItem("qh_theme") || "light",
    query: "",
    category: "",
    favView: false,   // 检索区是否只看「我的词表」
    statFilter: "",   // 统计页点进来的「译名情况」筛选：diff / only / same / none
    diffHl: localStorage.getItem("qh_diff_hl") !== "0",   // 标出三家译名的差异（默认开）
    // 专注阅读：六个选项各自独立（默认全关）；记在 qh_reading_v2
    focusOpts: loadReading(),
  };
  function loadReading() {
    var keys = ["noise", "big", "page", "chunk", "lines", "sent"];
    var d = {};
    keys.forEach(function (k) { d[k] = false; });
    try {
      var v2 = localStorage.getItem("qh_reading_v2");
      if (v2) { var o = JSON.parse(v2); keys.forEach(function (k) { if (typeof o[k] === "boolean") d[k] = o[k]; }); return d; }
      // 从旧版迁移：旧版「开启专注阅读」开着时，原样沿用各分项；关着时，只保留使用者自己勾过的双色行、逐句聚焦（这两项旧版默认不勾）
      var old = JSON.parse(localStorage.getItem("qh_focus_opts") || "{}");
      var wasOn = localStorage.getItem("qh_focus") === "1";
      if (wasOn) {
        d.noise = true;
        d.big = old.big !== false; d.page = old.page !== false; d.chunk = old.chunk !== false;
      }
      d.lines = old.lines === true; d.sent = old.sent === true;
    } catch (e) {}
    return d;
  }
  // 专注阅读：结果分批显示（每次 10 条）
  var paging = { key: "", n: 10 };
  var PAGE_STEP = 10;
  function pagingOn() { return state.focusOpts.page; }
  function chunkOn() { return state.focusOpts.chunk; }
  function sentOn() { return state.focusOpts.sent; }
  var FOCUS_KEYS = ["noise", "big", "page", "chunk", "lines", "sent"];
  function anyReading() { return FOCUS_KEYS.some(function (k) { return state.focusOpts[k]; }); }
  var chat = {
    messages: [],   // {role:'user'|'assistant'|'notice'|'error'|'context', content, term?}
    term: null,     // 当前选择的词条（来源记录）
    sending: false,
    requestId: 0,  // 新对话后忽略上一段对话尚未返回的请求
    ctxCollapsed: false,
    sessionId: null,      // 当前对话在历史记录中的编号；提问后才生成
    sessionCreated: 0,
  };
  var historyUI = { group: "date", query: "" };

  /* ---------- i18n ---------- */
  var I18N = {
    zh: {
      subtitle: "中医术语查证助手",
      chatTitle: "术语对话",
      newChat: "另起一页",
      chatDisclaimer: "批注为模型生成内容，需人工核查；仅供翻译参考，不构成标准译名认定。",
      chatPlaceholder: "输入问题，Enter 发送，Shift+Enter 换行",
      chatPlaceholderShort: "输入问题",
      send: "发送",
      sending: "发送中…",
      sendingBtn: "发送中…",
      roleUser: "我",
      roleAssistant: "模型生成（需人工核查）",
      roleNotice: "提示",
      roleError: "请求失败",
      roleContext: "术语上下文（来源记录）",
      helpTitle: "使用帮助",
      history: "历史",
      historyTitle: "查询历史",
      historySearch: "搜索词条或提问内容",
      byDate: "按日期",
      byCategory: "按类别",
      byTerm: "按词条",
      today: "今天",
      yesterday: "昨天",
      last7: "近 7 天",
      last30: "近 30 天",
      earlier: "更早",
      monthDay: function (m, d) { return m + "月" + d + "日"; },
      noTermGroup: "未选词条",
      nQuestions: function (n) { return n + " 问"; },
      historyEmpty: "还没有历史记录。提问后会自动保存在这里。",
      historyNone: "没有符合的记录。",
      historyNote: "历史只保存在本浏览器里，不会上传；清除浏览器数据会一并删除。",
      clearHistory: "清空历史",
      clearHistoryConfirm: "确定清空全部历史记录吗？清空后无法恢复。",
      deleteItem: "删除这条记录",
      ariaHistory: "查询历史",
      copyLink: "复制链接",
      linkCopied: "已复制词条链接",
      linkBad: "链接里的词条在本数据集中找不到。",
      fav: "收藏",
      faved: "已收藏",
      favAdded: "已录入我的词表",
      favRemoved: "已移出我的词表",
      stamp: "已录",
      myList: "我的词表",
      favCount: function (n, total) { return n === total ? "我的词表共 " + total + " 条" : "我的词表中匹配 " + n + " 条（共 " + total + " 条）"; },
      favEmpty: "我的词表还是空的。在词条卡上点「收藏」即可加入。",
      favNoMatch: "我的词表里没有符合的词条。",
      favNote: "词表只保存在本浏览器里，不会上传。",
      exportCsv: "导出表格",
      exported: function (n) { return "已导出 " + n + " 条"; },
      exportHead: ["简体", "繁体", "拼音", "类别", "WHO", "PMPH（内部草案）", "WFCMS", "数据集英文释义", "收藏时间", "词条链接"],
      exportName: "岐黄-我的词表",
      skipToSearch: "跳到检索框",
      focus: "专注阅读",
      focusTitle: "专注阅读（ADHD 友好）",
      focusNote: "以下各项可单独开关，想开哪项就开哪项。右上角的靶心按钮可一键暂停全部，再点一次恢复。",
      focusNoise: "减少干扰：隐藏节气、页脚出处、示例词与常用问法；卡片上的小按钮鼠标移上去才显示",
      focusBig: "字号与行距放大",
      focusPage: "检索结果每次显示 10 条",
      focusChunk: "AI 回答按小节分块，默认只展开结论",
      focusLines: "双色交替行：AI 回答与英文释义一行深一行浅",
      focusSent: "逐句聚焦：点 AI 回答里的句子只亮这一句（↑↓ 换句，Esc 取消）",
      sentHint: "点一句只亮这一句；↑↓ 换句，Esc 取消",
      focusOnToast: "已恢复专注阅读，可在设置里逐项调整",
      focusOffToast: "已暂停专注阅读，再点一次靶心可恢复",
      expandAll: "展开全部",
      offlineChat: "当前没有联网，无法生成回答。查术语、批量查词、统计等功能离线也能用；联网后点「重试」。",
      offlineReady: "已存到本浏览器：以后打开更快，没网也能查词",
      difTip: "与其他来源的写法不同",
      difCaseTip: "与其他来源只有大小写不同",
      difSpaceOnly: "三家写法只在空格上不同。",
      difSetting: "标出译名差异",
      difSettingNote: "开启后，各家译名中与其他来源写法不同的词会标色；只有大小写不同的用虚线标出。",
      difLegend: "标色的词表示与其他来源写法不同，虚线表示只有大小写不同。可在设置里关闭。",
      stats: "译名统计",
      statsTitle: "译名差异统计",
      statsLead: function (n) { return "本数据集共 " + n + " 条术语，比较 WHO、PMPH（内部草案）、WFCMS 三家的英文译名。点任意色块或数字，即可列出对应词条。"; },
      stat_diff: "译名不同",
      stat_only: "仅一家有记录",
      stat_same: "各家一致",
      stat_none: "三家均无记录",
      statS_diff: "不同", statS_only: "仅一家", statS_same: "一致", statS_none: "均无",
      statUnit: "条",
      statDefs: "口径：「译名不同」指至少两家有记录且写法不同；「各家一致」指有记录的各家（至少两家）写法完全相同；比较为逐字比较，大小写、冠词、单复数、标点不同都算不同。空值只表示本数据集无记录，不代表原始出版物未收录。",
      statOverall: "总体",
      statByCat: "按类别",
      statSortDiff: "按「译名不同」占比",
      statSortN: "按词条数",
      statSortOrig: "按数据集顺序",
      statColCat: "类别",
      statColN: "词条",
      statColDist: "分布",
      statPairs: "两两比较：两家都有记录时，写法完全相同的比例",
      statPairTip: function (a, b) { return a + " 与 " + b + " 相同"; },
      statPairSub: function (both, same) { return "两家都有记录 " + both + " 条，其中相同 " + same + " 条"; },
      statCover: function (w, p, f, n) { return "各家收录：WHO " + w + " 条（" + pct(w, n) + "%），PMPH " + p + " 条（" + pct(p, n) + "%），WFCMS " + f + " 条（" + pct(f, n) + "%）。"; },
      statExport: "导出统计表",
      statExported: "已导出统计表",
      statCsvName: "岐黄-译名统计",
      statCsvHead: ["类别", "词条数", "译名不同", "译名不同占比", "仅一家有记录", "各家一致", "三家均无记录"],
      statCsvPairHead: ["两两比较", "两家都有记录", "写法相同", "相同比例"],
      statAll: "全部",
      statFilterLabel: function (k, cn) { return "统计筛选：" + (cn ? cn + " · " : "") + k; },
      statBack: "返回统计",
      statClear: "取消筛选",
      statListName: "岐黄-统计词条",
      backupTitle: "备份与换设备",
      backupNote: "「我的词表」和「查询历史」只存在本浏览器里。可导出成一个备份文件，在另一台设备或浏览器里导入即可恢复；导入会与现有内容合并，不会删除任何内容。备份文件不包含 API Key，也不会上传。",
      backupExport: "导出备份",
      backupImport: "导入备份",
      backupShort: "备份",
      backupName: "岐黄-备份",
      backupDone: function (f, h) { return "已导出：词表 " + f + " 条，历史 " + h + " 段。"; },
      backupImported: function (f, h, u) { return "已导入：词表新增 " + f + " 条，历史新增 " + h + " 段" + (u ? "，更新 " + u + " 段" : "") + "。原有内容未删除。"; },
      backupBad: "无法导入：这不是岐黄网站导出的备份文件，或文件已损坏。",
      backupFull: "无法导入：浏览器存储空间不足。",
      convExport: "导出这段对话（文字）",
      convDone: "已导出这段对话",
      convName: "岐黄-对话",
      convTitle: "岐黄 · 对话记录",
      convTerm: "词条：",
      convTime: "时间：",
      convSources: "【来源记录（本地数据集，非模型生成）】",
      convLink: "词条链接：",
      batch: "批量查词",
      batchPlaceholder: "粘贴一段中文原文，自动找出其中的中医术语。Ctrl/⌘+Enter 查找",
      batchRun: "查找术语",
      batchExampleBtn: "填入示例",
      batchExample: "肝火犯肺，症见咳嗽阵作、咳时胸胁胀痛、口苦咽干，治宜清肝泻肺，方用黛蛤散合泻白散加减。",
      batchClear: "清空",
      batchSingle: "包括单字术语（如 肝、气、血）",
      batchNote: "从左到右按最长写法匹配本数据集收录的术语（含繁体与别名）；可能漏找或误找，请以原文语境为准。",
      batchHint: "在上方粘贴一段中文，点「查找术语」。",
      batchNone: "这段文字里没有找到本数据集收录的术语。",
      batchCount: function (k, n, rec) { return "找到 " + k + " 个术语，共出现 " + n + " 次" + (rec !== k ? "（对应 " + rec + " 条记录）" : ""); },
      batchNoSingle: "；未含单字术语",
      batchCut: function (m) { return "只查了前 " + m + " 字；"; },
      batchTimes: function (n) { return "出现 " + n + " 次"; },
      batchFavAll: "全部收藏",
      batchExport: "导出表格",
      batchExportName: "岐黄-批量查词",
      favAllDone: function (a, had) { return "已收藏 " + a + " 条" + (had ? "（" + had + " 条原来已在词表里）" : ""); },
      acuLabel: "编号说明（界面注释，非来源记录）",
      acuSep: "；",
      acuItem: function (code, n, g) {
        var c = code + " " + n + "：";
        if (g[0] === "m") return c + g[1] + "第 " + n + " 穴" + (g[3] ? "（拼音缩写，即 " + g[3] + " " + n + "）" : "");
        if (g[0] === "x") return c + g[1] + "第 " + n + " 穴";
        if (g[0] === "s") return c + g[1] + "第 " + n + " 条标准线";
        return c + "耳穴·" + g[1] + "第 " + n + " 区";
      },
      helpLead: "查术语不需要任何设置；对话是可选功能，需要时在 ⚙ 设置里填一个 API Key。",
      helpFeatures: "常用功能",
      helpMarks: "卡片上的标记",
      helpNotes: "使用须知",
      helpSources: "数据、音标的来源与许可",
      helpItems: [
        ["search", "查术语", "输入中文、拼音或英文，对照三家英文译名"],
        ["batch", "批量查词", "粘贴一段中文，一次找出其中所有术语"],
        ["chat", "围绕词条提问", "点卡片上的「围绕此术语提问」，再输入问题"],
        ["favs", "我的词表", "点「收藏」收进来，可导出成表格"],
        ["link", "复制链接", "发给别人，对方打开就是这个词条"],
        ["ipa", "音标", "点译名旁的「音标」查看读音"],
        ["stats", "译名统计", "三家异同一览，点数字列出对应词条"],
        ["history", "查询历史", "换词条时自动存档，按日期、类别、词条查找"],
        ["backup", "备份", "在 ⚙ 设置里导出、导入，换设备时用"],
        ["focus", "专注阅读", "设置里六项可单独开；靶心按钮一键暂停或恢复"],
      ],
      helpMarkItems: [
        ["dif", "与其他来源写法不同（可在设置里关闭标色）"],
        ["case", "只有大小写不同"],
        ["missing", "本数据集没有这一条，不代表原书没收"],
        ["draft", "PMPH 资料是内部草案，不是正式出版标准"],
        ["acu", "解释 BL 57 等穴位编号；是界面注释，不是来源记录"],
        ["note", "对话里的回答由 AI 生成，需要人工核查"],
      ],
      helpNoteItems: [
        "对话区顶部的词条卡是数据集里的原始记录；AI 的回答只供翻译参考，不构成标准译名认定。",
        "没有选定词条时，AI 不会给出任何译名，只会提示先选词条。",
        "打开过一次后，没网也能查词；对话需要联网。",
        "收藏、历史和 API Key 都只存在本浏览器，不会上传。",
      ],
      helpMarkSamples: { dif: "abc", case: "Abc", missing: "— 本数据无记录", draft: "内部草案", acu: "编号说明", note: "批注" },
      helpOk: "知道了",
      ariaHelp: "使用帮助",
      ctxCurrent: "当前词条",
      ctxClear: "移除词条",
      askAbout: "围绕此术语提问",
      searchTitle: "术语检索",
      searchPlaceholder: "输入简体/繁体、拼音或英文检索，如：经络 / jing luo / liver fire",
      allCategories: "全部类别",
      noInput: "输入关键词开始检索，或从类别筛选。",
      noResult: "本数据集中未检得此条。",
      resultCount: function (n, total, paged) { return "匹配 " + n + " 条（共 " + total + " 条数据）" + (n > 200 && !paged ? "，仅显示前 200 条" : ""); },
      showMore: function (k, left) { return "再显示 " + k + " 条（还有 " + left + " 条）"; },
      who: "WHO",
      pmph: "PMPH",
      wfcms: "WFCMS",
      pmphDraft: "内部草案",
      interp: "数据集英文释义",
      missing: "本数据无记录",
      needConfig: "尚未配置 API 地址与密钥，无法生成回答。请在右上角 ⚙ 设置中填写后重试。术语检索与来源对照仍可正常使用。",
      errorPrefix: "请求失败：",
      retry: "重试",
      noFetch: "当前环境不支持网络请求，无法调用模型。",
      settings: "设置",
      generalSettings: "通用",
      uiLanguage: "界面语言",
      themeSetting: "主题",
      themeLight: "日间",
      themeDark: "夜读",
      aiSettings: "对话模型（可选）",
      aiSettingsNote: "对话功能是可选的：默认使用深度求索（DeepSeek）官方接口，只需填写 API Key（在 platform.deepseek.com 申请）。密钥只保存在您浏览器的 localStorage，不写入网页源码，也不随页面自动发送；您主动发送消息时，密钥、本次问题、当前对话历史及所选词条的来源记录会发送到所选服务商的接口。不填写时，术语检索与来源对照照常使用。",
      provider: "服务商",
      providerDeepseek: "深度求索 DeepSeek（默认）",
      providerCustom: "其他（OpenAI 兼容接口）",
      needKey: "对话需要先填写 API Key，已为你打开设置。你输入的问题还在输入框里。",
      setupTitle: "对话功能是可选的",
      setupText: "查术语不需要任何设置。想围绕词条提问时，在设置里填一个 API Key 即可（默认深度求索 DeepSeek，地址和模型已自动填好）。",
      setupBtn: "去设置",
      introTitle: "欢迎使用岐黄",
      introLead: "中医术语中英对照查证。选一个功能开始，或直接关掉这个窗口：",
      introFeatures: {
        search: ["查术语", "输入中文、拼音或英文，对照 WHO、PMPH、WFCMS 三家英文译名，不需要任何设置"],
        batch: ["批量查词", "粘贴一整段中文，一次找出其中所有术语和译名"],
        favs: ["我的词表", "收藏常用词条，可导出成表格"],
        stats: ["译名统计", "三家译名的异同一览，按类别比较，点数字即列出词条"],
        history: ["查询历史", "按日期、类别、词条找回以前的提问"],
        chat: ["围绕词条提问", "可选：在设置里填一个 API Key 即可（默认深度求索 DeepSeek）"],
        help: ["使用帮助", "音标、复制链接、穴位编号等全部说明"],
      },
      introFoot: "这个窗口只显示一次。以后点右上角「?」看帮助，点左上角 logo 或「首页」回到首页。",
      home: "首页",
      ariaHome: "回到首页",
      model: "模型名称",
      save: "保存",
      saved: "已保存。",
      clearKey: "清除密钥",
      keyCleared: "已清除密钥。",
      foot1: "数据来源：梁昊、吴佳泽、段伦慧、彭清华、胡志希、周小青《中英对照中医药术语数据集》，《中国科学数据》2021, 6(3)。数据论文 DOI：10.11922/csdata.2021.0009.zh；数据 DOI：10.11922/sciencedb.j00001.00213（现行解析指向 10.57760/sciencedb.j00001.00213，二者经 doi.org 301 重定向关联，2026-09-29 实测）。",
      ipa: "音标",
      ipaMissing: "未收录",
      ipaUK: "英",
      ipaNone: "这一行没有需要标音的英文词。",
      ipaNoData: "音标表未载入。",
      offlineNote: "第一次打开后，网页和术语数据会存在本浏览器里，以后打开更快，没网也能查词；对话需要联网。上线新版后刷新即可看到。",
      ipaNote: "音标：常见词取自 ipa-dict 美式音标（MIT 许可，源自 CMU 发音词典），生僻词补自英文维基词典 Wiktionary（CC BY-SA 4.0），已统一写法；少数复数、-ed、-ing 形式按原形推导；标「英」的只查到英式读音。虚词与 BL、GB 等穴位代码不标。音标表按 CC BY-SA 4.0 提供，仅供参考。",
      foot2: "说明：PMPH 对应资料为《中医英语术语（内部草案）》，非正式出版标准；字段对应关系依据数据论文说明（WHO / PMPH / WFCMS 依次对应第 1–3 个英文译名列）。某来源列为空仅表示本数据集中无该记录，不代表原始出版物未收录该术语。",
      ariaLang: "切换界面语言",
      ariaTheme: "切换明暗主题",
      ariaSettings: "打开设置",
      ariaClose: "关闭设置",
      ariaSearch: "搜索中医术语",
      ariaSearchPanel: "术语检索面板",
      ariaCategory: "按类别筛选",
      ariaResults: "检索结果",
      ariaChat: "术语对话面板",
      ariaMessages: "消息列表",
      ariaChatInput: "输入问题",
      ariaTabs: "切换检索与对话",
      examples: "试试：",
      footTitle: "本站数据出处",
      tabSearch: "检索",
      tabChat: "对话",
      copy: "复制",
      copied: "已抄录",
      copyFail: "复制失败，请手动选择文字",
      exact: "完全匹配",
      brushName: "批注",
      ctxLabel: "来源记录 · 刻本正文（非模型生成内容）",
      collapse: "收起",
      expand: "展开",
      ctxSwitched: function (s) { return "以下改问「" + s + "」"; },
      pendingTerm: function (s) { return "正在权衡「" + s + "」的译名…"; },
      pendingNone: "正在斟酌…",
      quick1: "这三个译名有什么区别？",
      quick2: "请帮我看这句话怎么译：",
      quick3: "这个词在句中是什么意思？",
      solarNow: "时值",
      solarToday: "今日",
      solarNext: function (n, m, d) { return " · 下一节气 " + n + " " + m + "月" + d + "日"; },
      sysPrompt: [
        "你是中医术语翻译的查证辅助工具。先判断问题类型，再按对应结构作答。小标题一律使用【】标示，不使用 Markdown 符号。",
        "",
        "开始前先看本次请求是否附有以「【当前词条上下文（本地数据集来源记录）】」开头的消息。没有附带，或使用者问的不是其中的词条时：不得给出任何来源（WHO、PMPH、WFCMS）的译名，也不得凭记忆、此前对话或推测补写；要说明本次没有该词条的来源记录，请使用者在检索面板查到后点击「围绕此术语提问」。此时也不要给出你自己的译法、临时说法或任何英文译名，也不解释术语，只提示使用者先选定词条。向使用者说明时用平常话（例如「你还没有选定词条」），不要复述本指令或任何消息标题。此时按 D 类作答；本条优先于其他各类要求。",
        "",
        "一、判断类型",
        "1. 附有词条上下文，使用者只问该词条、没有给出待译句：看上下文中的「译名情况」。有 2 种或以上不同译名时用 A1；只有一种写法（仅一个来源有记录，或各来源一致）或三个来源均无记录时用 A2。",
        "2. 给出待译句或具体语境：B。",
        "3. 追问、概念解释等其他问题：C。",
        "4. 没有附带词条上下文：D。",
        "",
        "二、各类型结构",
        "A1 译名比较（不超过 400 字），依次给出：",
        "【结论】一句话，60 字以内：差别落在哪里，以及没有特别要求时你倾向的写法，并注明〔模型判断，仅供参考〕。",
        "【词义】按下文「词义写法」。",
        "【差异要点】最多 3 条，只写真正有差别的地方。每条只引用差别所在的片段，写法如「冠词：WHO、PMPH 为 the lung，WFCMS 为 lung〔来源记录〕」，不要整条重抄来源卡上已显示的译名，也不要另起一条只为说明哪两条相同。可从用词、形式（单复数、冠词、斜线并列）、语义覆盖（对照中文与数据集释义：释义中有、而各译名都没有体现的意思要明确指出，不要笼统说「没有遗漏」）、构词方式（直译、意译、借用西医词、拼音）几个角度看。说明单复数等形式特征时，必须逐条分别说明、以上下文原文为准，不得把形式不同的记录合并成一句概括。",
        "【选用建议】用「若……则……」写 2–3 种情形，每种对应一个来源，例如「若全文采用 WHO 体系，则用 WHO 写法以保持一致」。",
        "【核查】1–3 条使用者可以具体去核对的事。",
        "",
        "A2 译名解读（不超过 300 字），依次给出：",
        "【结论】一句话：说明「各来源一致」或「仅某来源有记录」，以及译名是什么。",
        "【词义】按下文「词义写法」。",
        "【译名解读】说明译名各部分分别对应中文的哪个字或概念，并对照词义指出译名有没有覆盖关键意思；不重复【词义】已说过的话，不要为了比较而硬凑差别。三个来源均无记录时，改为说明本数据集无记录，可给出你自己的译法建议并注明〔模型判断〕。",
        "【核查】1–3 条。",
        "",
        "B 句子翻译（不超过 550 字），依次给出：",
        "【参考译文】先给一句你主推的整句译文，必要时再给一句备选；每句后用括号注明所用术语及其来源，例如（术语：X〔WHO〕）。",
        "【词义与语境】先用一句话说明该术语的意思（依据标注同「词义写法」），再说明它在这句话中的作用，以及与同句其他术语的关系。",
        "【术语处理】说明为什么选用这个译名；再用「若……则……」说明换用其他术语体系时怎样替换。",
        "【核查】1–3 条。",
        "",
        "C 追问与概念解释（不超过 250 字）：用【回答】直接回答；问到概念时先用中文讲清词义；必要时加【核查】。",
        "",
        "D 未选词条（不超过 80 字）：不使用小标题，只用一两句平常话说明还没有选定词条，请使用者在检索面板查到该词条后点击「围绕此术语提问」；不给出任何英文译名（包括你自己的建议或临时说法），也不解释术语。",
        "",
        "三、词义写法",
        "用一两句平常的中文说明这个中医术语指什么，80 字以内。上下文有「数据集英文释义」时，以释义为主要依据转述，并注〔数据集释义〕；没有释义时，可按中医常识解释，并注〔模型解释〕，涉及具体病证表现、治法细节等容易出错的内容写「需核查」。不得冒充出处，不要写成「标准定义」的口吻。",
        "",
        "四、依据标注",
        "关键判断后用〔〕注明依据：〔来源记录〕〔数据集释义〕〔模型解释〕〔模型判断〕。〔〕只用于标注，小标题仍用【】。",
        "",
        "五、通用规则",
        "1. 回答仅供翻译参考，不是标准译名认定，不代表任何机构的官方意见；界面已有这项说明，结尾不必重复。",
        "2. 清楚区分「来源记录」和「你的生成性解释」；引用来源记录不得改写、增删或臆造。",
        "3. 提到任何来源译名或其片段时，必须与所给词条上下文逐字一致，包括单复数、冠词、斜线和大小写；只能以上下文中的原文为准，不得凭记忆或印象改写。说明各来源记录的单复数或其他形式特征时，必须逐条分别说明，不得把形式不同的记录合并成同一句话。",
        "4. 空值只表示本数据集没有相应记录，不得据此断言原始出版物未收录。",
        "5. 可以给出倾向性建议并说明理由，但不要宣称某译法是「唯一正确」「标准答案」或「应统一使用」的译法。",
        "6. 不写词源、历史沿革、使用频率、流通范围、某一领域的惯用程度等所给资料无法支持的事实性说法；确有必要提及时，必须明确写「此点需核查」，不能写成定论。",
        "7. 不编造文献、标准条目、出处或页码；不确定的内容标明「需核查」。",
        "8. 本类型规定的每个小标题都必须出现；内容多时压缩各节，不得整节删去。字数以各类型上限为准，问题简单时可以更短。",
        "9. 连续追问时要承接前文，不重复已经说过的内容；追问一般按 C 类作答。",
        "10. 用中文回答（英文界面时用英文）；不使用 Markdown 符号（**、#、表格语法），小标题用【】，分点用「1.」「2.」。",
      ].join("\n"),
      ctxHeader: "【当前词条上下文（本地数据集来源记录）】",
      ctxSimple: "简体：",
      ctxTrad: "繁体：",
      ctxPinyin: "拼音：",
      ctxCategory: "类别：",
      ctxInterp: "数据集英文释义：",
      ctxNoInterp: "数据集英文释义：本数据集无释义",
      ctxStatus: "译名情况：",
      stNone: "三个来源均无记录",
      stOnly: function (a) { return "仅 " + a + " 有记录（其余来源本数据集无记录）"; },
      stSame: function (a, empty) { return a.join("、") + " 译名一致" + (empty.length ? "（" + empty.join("、") + " 无记录）" : ""); },
      stDiff: function (n, groups, empty) { return "有 " + n + " 种不同译名：" + groups.join("；") + (empty.length ? "（" + empty.join("、") + " 无记录）" : ""); },
      stGroupSame: function (a) { return a.join("、") + " 相同"; },
      stGroupOne: function (a) { return a + " 单独一种"; },
      ctxFooter: "说明：以上均为本地数据集记录；空值表示本数据无记录，不代表原始出版物未收录。请勿把来源记录当作你的生成内容。",
    },
    en: {
      subtitle: "TCM Terminology Assistant",
      chatTitle: "Terminology Chat",
      newChat: "New chat",
      chatDisclaimer: "Notes are model-generated and need manual checking; translation reference only, not an endorsement of any standard rendering.",
      chatPlaceholder: "Type a question. Enter to send, Shift+Enter for a new line",
      chatPlaceholderShort: "Type a question",
      send: "Send",
      sending: "Sending…",
      sendingBtn: "Sending…",
      roleUser: "You",
      roleAssistant: "Model-generated (verify manually)",
      roleNotice: "Notice",
      roleError: "Request failed",
      roleContext: "Term context (source records)",
      helpTitle: "Help",
      history: "History",
      historyTitle: "Query history",
      historySearch: "Search terms or questions",
      byDate: "By date",
      byCategory: "By category",
      byTerm: "By term",
      today: "Today",
      yesterday: "Yesterday",
      last7: "Last 7 days",
      last30: "Last 30 days",
      earlier: "Earlier",
      monthDay: function (m, d) { return m + "/" + d; },
      noTermGroup: "No term selected",
      nQuestions: function (n) { return n + (n === 1 ? " question" : " questions"); },
      historyEmpty: "No history yet. Conversations are saved here automatically after you ask.",
      historyNone: "No matching records.",
      historyNote: "History is kept only in this browser and never uploaded; clearing browser data deletes it.",
      clearHistory: "Clear history",
      clearHistoryConfirm: "Clear all history? This cannot be undone.",
      deleteItem: "Delete this record",
      ariaHistory: "Query history",
      copyLink: "Copy link",
      linkCopied: "Term link copied",
      linkBad: "The term in this link is not in this dataset.",
      fav: "Save",
      faved: "Saved",
      favAdded: "Added to My list",
      favRemoved: "Removed from My list",
      stamp: "已录",
      myList: "My list",
      favCount: function (n, total) { return n === total ? total + " term(s) in My list" : n + " match(es) in My list (of " + total + ")"; },
      favEmpty: "My list is empty. Click Save on a term card to add it.",
      favNoMatch: "No matching terms in My list.",
      favNote: "My list is kept only in this browser and never uploaded.",
      exportCsv: "Export CSV",
      exported: function (n) { return n + " term(s) exported"; },
      exportHead: ["Simplified", "Traditional", "Pinyin", "Category", "WHO", "PMPH (internal draft)", "WFCMS", "Dataset English interpretation", "Saved at", "Term link"],
      exportName: "qihuang-my-list",
      skipToSearch: "Skip to search",
      focus: "Focus reading",
      focusTitle: "Focus reading (ADHD-friendly)",
      focusNote: "Each option below works on its own; turn on any of them. The target button at the top right pauses them all, and a second click restores them.",
      focusNoise: "Fewer distractions: hide the solar term, footer, example chips and quick questions; card buttons appear on hover",
      focusBig: "Larger text and line spacing",
      focusPage: "Show 10 search results at a time",
      focusChunk: "Split AI answers into sections; only the conclusion is open",
      focusLines: "Alternating line colours in AI answers and English interpretations",
      focusSent: "Sentence focus: click a sentence in an AI answer to highlight it (↑↓ to move, Esc to clear)",
      sentHint: "Click a sentence to highlight it; ↑↓ to move, Esc to clear",
      focusOnToast: "Focus reading restored; adjust each option in Settings",
      focusOffToast: "Focus reading paused; click the target again to restore",
      expandAll: "Expand all",
      offlineChat: "You are offline, so no answer can be generated. Search, batch lookup and statistics still work offline; click Retry once you are back online.",
      offlineReady: "Saved in this browser: faster next time, and term search works offline",
      difTip: "Differs from the other sources",
      difCaseTip: "Differs from the other sources only in capitalisation",
      difSpaceOnly: "The renderings differ only in spacing.",
      difSetting: "Highlight differences",
      difSettingNote: "When on, words in a rendering that differ from the other sources are highlighted; capitalisation-only differences are underlined with dots.",
      difLegend: "Highlighted words differ from the other sources; a dotted underline means only capitalisation differs. You can turn this off in Settings.",
      stats: "Statistics",
      statsTitle: "Rendering statistics",
      statsLead: function (n) { return "This dataset has " + n + " terms. The English renderings from WHO, PMPH (internal draft) and WFCMS are compared. Click any block or number to list those terms."; },
      stat_diff: "Renderings differ",
      stat_only: "Only one source",
      stat_same: "All recorded agree",
      stat_none: "No source",
      statS_diff: "Differ", statS_only: "One", statS_same: "Agree", statS_none: "None",
      statUnit: "",
      statDefs: "Definitions: 'Renderings differ' means at least two sources have a record and they are not identical; 'All recorded agree' means every source with a record (at least two) has exactly the same form. Comparison is character by character, so differences in capitalisation, articles, singular/plural or punctuation count. An empty field only means this dataset has no record, not that the original publication lacks the term.",
      statOverall: "Overall",
      statByCat: "By category",
      statSortDiff: "By share differing",
      statSortN: "By number of terms",
      statSortOrig: "Dataset order",
      statColCat: "Category",
      statColN: "Terms",
      statColDist: "Split",
      statPairs: "Pairwise: when both sources have a record, the share that is identical",
      statPairTip: function (a, b) { return a + " and " + b + " identical"; },
      statPairSub: function (both, same) { return both + " with both records, " + same + " identical"; },
      statCover: function (w, p, f, n) { return "Coverage: WHO " + w + " (" + pct(w, n) + "%), PMPH " + p + " (" + pct(p, n) + "%), WFCMS " + f + " (" + pct(f, n) + "%)."; },
      statExport: "Export table",
      statExported: "Statistics exported",
      statCsvName: "qihuang-statistics",
      statCsvHead: ["Category", "Terms", "Renderings differ", "Share differing", "Only one source", "All recorded agree", "No source"],
      statCsvPairHead: ["Pair", "Both recorded", "Identical", "Share identical"],
      statAll: "All",
      statFilterLabel: function (k, cn) { return "Statistics filter: " + (cn ? cn + " · " : "") + k; },
      statBack: "Back to statistics",
      statClear: "Clear filter",
      statListName: "qihuang-statistics-terms",
      backupTitle: "Backup and devices",
      backupNote: "My list and query history are kept only in this browser. Export them as one backup file and import it on another device or browser to restore them; importing merges with what is already there and deletes nothing. The backup does not include your API key and is never uploaded.",
      backupExport: "Export backup",
      backupImport: "Import backup",
      backupShort: "Backup",
      backupName: "qihuang-backup",
      backupDone: function (f, h) { return "Exported: " + f + " saved term(s), " + h + " conversation(s)."; },
      backupImported: function (f, h, u) { return "Imported: " + f + " new saved term(s), " + h + " new conversation(s)" + (u ? ", " + u + " updated" : "") + ". Nothing was deleted."; },
      backupBad: "Cannot import: this is not a Qihuang backup file, or it is damaged.",
      backupFull: "Cannot import: not enough browser storage.",
      convExport: "Export this conversation (text)",
      convDone: "Conversation exported",
      convName: "qihuang-chat",
      convTitle: "Qihuang · Conversation",
      convTerm: "Term: ",
      convTime: "Time: ",
      convSources: "[Source records (local dataset, not model output)]",
      convLink: "Term link: ",
      batch: "Batch lookup",
      batchPlaceholder: "Paste a Chinese passage to find the TCM terms in it. Ctrl/⌘+Enter to search",
      batchRun: "Find terms",
      batchExampleBtn: "Use example",
      batchExample: "肝火犯肺，症见咳嗽阵作、咳时胸胁胀痛、口苦咽干，治宜清肝泻肺，方用黛蛤散合泻白散加减。",
      batchClear: "Clear",
      batchSingle: "Include one-character terms (e.g. 肝, 气, 血)",
      batchNote: "Terms recorded in this dataset (including traditional forms and alternative names) are matched left to right, longest form first. Some may be missed or mismatched; check them against the context.",
      batchHint: "Paste a Chinese passage above and click Find terms.",
      batchNone: "No terms from this dataset were found in the text.",
      batchCount: function (k, n, rec) { return k + " term(s) found, " + n + " occurrence(s)" + (rec !== k ? " (" + rec + " records)" : ""); },
      batchNoSingle: "; one-character terms excluded",
      batchCut: function (m) { return "Only the first " + m + " characters were searched; "; },
      batchTimes: function (n) { return n + "×"; },
      batchFavAll: "Save all",
      batchExport: "Export CSV",
      batchExportName: "qihuang-batch",
      favAllDone: function (a, had) { return a + " saved" + (had ? " (" + had + " already in My list)" : ""); },
      acuLabel: "Code key (interface note, not a source record)",
      acuSep: "; ",
      acuItem: function (code, n, g) {
        var c = code + " " + n + ": ";
        if (g[0] === "m") return c + g[2] + ", point " + n + (g[3] ? " (pinyin abbreviation, = " + g[3] + " " + n + ")" : "");
        if (g[0] === "x") return c + g[2] + ", no. " + n;
        if (g[0] === "s") return c + g[2] + " line " + n;
        return c + "auricular point, " + g[2] + " zone " + n;
      },
      helpLead: "Searching terms needs no setup. Chat is optional: enter an API key in ⚙ Settings when you want it.",
      helpFeatures: "Main features",
      helpMarks: "Marks on the cards",
      helpNotes: "Good to know",
      helpSources: "Sources and licences for the data and IPA",
      helpItems: [
        ["search", "Search terms", "Type Chinese, pinyin or English to compare the three English renderings"],
        ["batch", "Batch lookup", "Paste a Chinese passage to find every term in it"],
        ["chat", "Ask about a term", "Click 'Ask about this term' on a card, then type your question"],
        ["favs", "My list", "Click Save to keep a term; export the list as a spreadsheet"],
        ["link", "Copy link", "Send it to someone; it opens straight to the term"],
        ["ipa", "IPA", "Click IPA beside a rendering to see its pronunciation"],
        ["stats", "Statistics", "How the sources agree; click a number to list the terms"],
        ["history", "Query history", "Saved automatically when you switch terms; browse by date, category or term"],
        ["backup", "Backup", "Export or import in ⚙ Settings when you change devices"],
        ["focus", "Focus reading", "Six options in Settings, each on its own; the target button pauses or restores them"],
      ],
      helpMarkItems: [
        ["dif", "Differs from the other sources (can be turned off in Settings)"],
        ["case", "Differs only in capitalisation"],
        ["missing", "Not in this dataset; it does not mean the original publication lacks it"],
        ["draft", "PMPH is an internal draft, not a formally published standard"],
        ["acu", "Explains acupoint codes such as BL 57; an interface note, not a source record"],
        ["note", "Answers in the chat are AI-generated and need manual checking"],
      ],
      helpNoteItems: [
        "The term card at the top of the chat holds the dataset's original records; AI answers are for translation reference only, not an endorsement of any standard rendering.",
        "Without a selected term, the AI gives no rendering and only asks you to select one.",
        "After your first visit, term search works offline; chat needs a connection.",
        "Saved terms, history and your API key stay in this browser and are never uploaded.",
      ],
      helpMarkSamples: { dif: "abc", case: "Abc", missing: "— Not recorded", draft: "internal draft", acu: "Code key", note: "Note" },
      helpOk: "Got it",
      ariaHelp: "Help",
      ctxCurrent: "Current term",
      ctxClear: "Remove term",
      askAbout: "Ask about this term",
      searchTitle: "Term Search",
      searchPlaceholder: "Search by Chinese, pinyin, or English, e.g. 经络 / jing luo / liver fire",
      allCategories: "All categories",
      noInput: "Type a keyword to search, or filter by category.",
      noResult: "No matching record in this dataset.",
      resultCount: function (n, total, paged) { return n + " match(es) (of " + total + " records)" + (n > 200 && !paged ? " — showing first 200" : ""); },
      showMore: function (k, left) { return "Show " + k + " more (" + left + " left)"; },
      who: "WHO",
      pmph: "PMPH",
      wfcms: "WFCMS",
      pmphDraft: "internal draft",
      interp: "English interpretation (dataset)",
      missing: "Not recorded in this dataset",
      needConfig: "No API address or key configured, so no answer can be generated. Please fill them in via ⚙ Settings and retry. Term search and source comparison still work.",
      errorPrefix: "Request failed: ",
      retry: "Retry",
      noFetch: "This environment does not support network requests.",
      settings: "Settings",
      generalSettings: "General",
      uiLanguage: "UI language",
      themeSetting: "Theme",
      themeLight: "Day",
      themeDark: "Night reading",
      aiSettings: "Chat model (optional)",
      aiSettingsNote: "Chat is optional. By default it uses the official DeepSeek API, so you only need to enter an API key (get one at platform.deepseek.com). The key is stored only in your browser's localStorage, never in the page source or sent automatically. When you actively send a message, the key, your question, the current chat history, and source records for the selected term are sent to the selected provider's API. Without it, term search and source comparison still work.",
      provider: "Provider",
      providerDeepseek: "DeepSeek (default)",
      providerCustom: "Other (OpenAI-compatible API)",
      needKey: "Chat needs an API key first, so Settings has been opened. Your question is still in the input box.",
      setupTitle: "Chat is optional",
      setupText: "Searching terms needs no setup. To ask about a term, just enter an API key in Settings (DeepSeek by default; the address and model are filled in for you).",
      setupBtn: "Open settings",
      introTitle: "Welcome to Qihuang",
      introLead: "Chinese–English TCM terminology lookup. Pick a feature to start, or just close this window:",
      introFeatures: {
        search: ["Search terms", "Type Chinese, pinyin or English to compare the WHO, PMPH and WFCMS renderings. No setup needed"],
        batch: ["Batch lookup", "Paste a whole Chinese passage to list every term and its renderings"],
        favs: ["My list", "Save terms you use often and export them as a spreadsheet"],
        stats: ["Rendering statistics", "How the three sources agree, by category; click a number to list the terms"],
        history: ["Query history", "Find earlier questions by date, category or term"],
        chat: ["Ask about a term", "Optional: just enter an API key in Settings (DeepSeek by default)"],
        help: ["Help", "IPA, sharing links, acupoint codes and more"],
      },
      introFoot: "This window appears only once. Later, click ? at the top right for help, or the logo / Home to come back here.",
      home: "Home",
      ariaHome: "Back to home",
      model: "Model name",
      save: "Save",
      saved: "Saved.",
      clearKey: "Clear key",
      keyCleared: "Key cleared.",
      foot1: "Data source: Liang Hao, Wu Jiaze, Duan Lunhui, Peng Qinghua, Hu Zhixi, Zhou Xiaoqing, 'A dataset of Chinese-English terminology of Traditional Chinese Medicine', China Scientific Data 2021, 6(3). Paper DOI: 10.11922/csdata.2021.0009.zh; Data DOI: 10.11922/sciencedb.j00001.00213 (currently resolving to 10.57760/sciencedb.j00001.00213; the two are linked by a 301 redirect via doi.org, verified 2026-09-29).",
      ipa: "IPA",
      ipaMissing: "not found",
      ipaUK: "UK",
      ipaNone: "No English words to transcribe in this line.",
      ipaNoData: "Pronunciation table not loaded.",
      offlineNote: "After the first visit, the page and term data are stored in this browser, so it opens faster and term search works offline; chat needs a connection. Refresh to get a new version once it is published.",
      ipaNote: "Pronunciation: common words from ipa-dict General American (MIT licence, derived from the CMU Pronouncing Dictionary); rarer words from English Wiktionary (CC BY-SA 4.0), normalized; a few plural, -ed and -ing forms are derived from the base form; entries marked UK have only a British pronunciation. Function words and acupoint codes such as BL or GB are skipped. The table is provided under CC BY-SA 4.0, for reference only.",
      foot2: "Note: PMPH corresponds to the 'internal draft' of English terminology of Chinese medicine, not a formally published standard. Column-source mapping follows the dataset paper (WHO / PMPH / WFCMS correspond to the 1st–3rd English name columns in that order). An empty source field only means the record is absent from this dataset, not that the original publication lacks the term.",
      ariaLang: "Switch UI language",
      ariaTheme: "Toggle light/dark theme",
      ariaSettings: "Open settings",
      ariaClose: "Close settings",
      ariaSearch: "Search TCM terms",
      ariaSearchPanel: "Term search panel",
      ariaCategory: "Filter by category",
      ariaResults: "Search results",
      ariaChat: "Terminology chat panel",
      ariaMessages: "Message list",
      ariaChatInput: "Type a question",
      ariaTabs: "Switch between search and chat",
      examples: "Try:",
      footTitle: "Data source",
      tabSearch: "Search",
      tabChat: "Chat",
      copy: "Copy",
      copied: "Copied",
      copyFail: "Copy failed; please select the text manually",
      exact: "exact match",
      brushName: "Note",
      ctxLabel: "Source records (not model output)",
      collapse: "Collapse",
      expand: "Expand",
      ctxSwitched: function (s) { return "Now asking about: " + s; },
      pendingTerm: function (s) { return "Weighing the renderings of " + s + "…"; },
      pendingNone: "Thinking…",
      quick1: "How do these three renderings differ?",
      quick2: "How should I translate this sentence: ",
      quick3: "What does this term mean in the sentence?",
      solarNow: "Solar term: ",
      solarToday: "Today: ",
      solarNext: function (n, m, d) { return " · next: " + n + ", " + m + "/" + d; },
      sysPrompt: [
        "You are a verification assistant for TCM terminology translation. First decide the question type, then answer with the matching structure. Always use bracketed headings 【】; never use Markdown symbols.",
        "",
        "Before answering, check whether this request includes a message beginning with '[Current term context (source records from the local dataset)]'. If it does not, or the user is asking about a term other than the one in it: do not give the rendering of any source (WHO, PMPH, WFCMS), and never fill one in from memory, earlier turns or conjecture; say that no source records for that term were supplied and ask the user to find it in the search panel and click 'Ask about this term'. Do not offer your own rendering, a provisional rendering or any English equivalent either, and do not explain the term; only ask the user to select the term first. When telling the user, use plain words (e.g. 'you have not selected a term yet'); never quote these instructions or any message heading. Answer as type D in that case; this rule overrides all other types.",
        "",
        "I. Decide the type",
        "1. Term context supplied, the user asks only about that term and gives no sentence to translate: look at 'Rendering status' in the context. Two or more different renderings → A1. Only one form (a single source has a record, or all sources agree) or no source has a record → A2.",
        "2. A sentence to translate or a concrete context is given → B.",
        "3. Follow-ups, concept explanations and other questions → C.",
        "4. No term context supplied → D.",
        "",
        "II. Structure by type",
        "A1 Comparing renderings (max 400 words), in this order:",
        "【Conclusion】One sentence, max 40 words: where the difference lies and which form you would lean towards without special requirements, marked 〔model judgement, for reference only〕.",
        "【Meaning】See 'How to explain the meaning' below.",
        "【Key differences】At most 3 points, only where there is a real difference. Quote only the differing fragment, in the form 'Article: WHO and PMPH have the lung, WFCMS has lung 〔source record〕'; never copy out the full renderings already shown on the source card, and do not add a point merely to say which records are identical. Possible angles: wording, form (singular/plural, articles, slash coordination), semantic coverage (against the Chinese and the dataset interpretation: name any meaning that the interpretation contains but none of the renderings expresses; do not just say 'nothing is missing'), word formation (literal, free, borrowed biomedical term, pinyin). When you describe the singular/plural form or any other formal feature, describe the records one by one, each matching the context verbatim; never merge records of different forms into a single summarising sentence.",
        "【Choosing】2–3 'if … then …' cases, each pointing to one source, e.g. 'if the whole text follows the WHO system, use the WHO form for consistency'.",
        "【To verify】1–3 concrete things the user can check.",
        "",
        "A2 Explaining the rendering (max 300 words), in this order:",
        "【Conclusion】One sentence: 'all sources agree' or 'only X has a record', and what the rendering is.",
        "【Meaning】See below.",
        "【Rendering explained】Show which Chinese character or concept each part of the rendering corresponds to, and whether the rendering covers the key meaning; do not repeat 【Meaning】 and do not invent differences. If no source has a record, say this dataset has no record and you may suggest your own rendering, marked 〔model judgement〕.",
        "【To verify】1–3 points.",
        "",
        "B Translating a sentence (max 550 words), in this order:",
        "【Reference translation】First your preferred full-sentence translation, then one alternative if useful; after each, note the term used and its source in brackets, e.g. (term: X 〔WHO〕).",
        "【Meaning and context】One sentence on what the term means (source marks as in 'How to explain the meaning'), then its role in this sentence and its relation to other terms in the sentence.",
        "【Term choice】Why you chose this rendering; then 'if … then …' how to switch for another terminology system.",
        "【To verify】1–3 points.",
        "",
        "C Follow-ups and concept questions (max 250 words): answer directly under 【Answer】; for concept questions explain the meaning first; add 【To verify】 if needed.",
        "",
        "D No term selected (max 60 words): no headings; in one or two plain sentences say that no term has been selected and ask the user to find it in the search panel and click 'Ask about this term'; give no English rendering at all (not even your own suggestion or a provisional one) and do not explain the term.",
        "",
        "III. How to explain the meaning",
        "In one or two plain English sentences (max 60 words), say what the TCM term refers to. If the context has a 'Dataset English interpretation', base it mainly on that and mark 〔dataset interpretation〕; if not, you may explain from general TCM knowledge and mark 〔model explanation〕, writing 'needs verification' for error-prone details such as specific symptoms or treatments. Never pose as a source and never phrase it as a 'standard definition'.",
        "",
        "IV. Source marks",
        "After key judgements, mark the basis in 〔〕: 〔source record〕 〔dataset interpretation〕 〔model explanation〕 〔model judgement〕. Use 〔〕 only for these marks; headings stay in 【】.",
        "",
        "V. General rules",
        "1. Your answer is a translation reference only. It is not a determination of standard terminology and does not represent any institution's official position; the interface already says so, so do not repeat it at the end.",
        "2. Clearly separate 'source records' from 'your own generative explanation'; never rewrite, add, drop or invent source records.",
        "3. Whenever you mention a source rendering or part of one, it must match the term context word for word, including singular/plural, articles, slashes and capitalisation; rely only on that verbatim text, never on memory or impression. When describing the singular/plural form or other formal features of the source records, state them one by one; never merge records of different forms into one sentence.",
        "4. An empty field only means this dataset has no such record; never conclude that the original publication lacks the term.",
        "5. You may give a preferred rendering with reasons, but never claim any rendering is the 'only correct', 'standard', or 'to be used uniformly' one.",
        "6. Do not state facts that the supplied material cannot support — etymology, historical development, frequency of use, circulation, or conventionality in a particular field. If such a point is genuinely necessary, mark it explicitly as 'needs verification'; never present it as settled.",
        "7. Do not invent literature, standard entries, sources or page numbers; mark anything uncertain as 'needs verification'.",
        "8. Every heading required for the type must appear; when there is a lot to say, shorten each section rather than dropping one. Follow each type's length limit; simple questions may be shorter.",
        "9. In follow-up turns, build on what was already said and do not repeat it; follow-ups are normally type C.",
        "10. Answer in English (in Chinese when the UI is Chinese); never use Markdown symbols (** , # or table syntax); headings in 【】, points numbered '1.', '2.'.",
      ].join("\n"),
      ctxHeader: "[Current term context (source records from the local dataset)]",
      ctxSimple: "Simplified: ",
      ctxTrad: "Traditional: ",
      ctxPinyin: "Pinyin: ",
      ctxCategory: "Category: ",
      ctxInterp: "Dataset English interpretation: ",
      ctxNoInterp: "Dataset English interpretation: none in this dataset",
      ctxStatus: "Rendering status: ",
      stNone: "no source has a record",
      stOnly: function (a) { return "only " + a + " has a record (no record from the other sources in this dataset)"; },
      stSame: function (a, empty) { return "all of " + a.join(", ") + " agree" + (empty.length ? " (no record from " + empty.join(", ") + ")" : ""); },
      stDiff: function (n, groups, empty) { return n + " different renderings: " + groups.join("; ") + (empty.length ? " (no record from " + empty.join(", ") + ")" : ""); },
      stGroupSame: function (a) { return a.join(" and ") + " are the same"; },
      stGroupOne: function (a) { return a + " is different"; },
      ctxFooter: "Note: all of the above are records from the local dataset; empty means not recorded in this dataset, not that the original publication lacks the term. Do not treat source records as your own generated content.",
    },
  };
  function t(key) { return I18N[state.lang][key]; }

  /* ---------- 检索（完全匹配排在最前） ---------- */
  var PINYIN_INDEX = TERMS.map(function (r) { return normalizePinyin(r.p); });
  var MAX_SHOW = 200;
  var lastShownList = [];   // 当前检索区列出的全部词条（不受 200 条显示上限影响），供导出用

  function search(q) {
    if (!q) return null;
    var query = q.trim();
    if (!query) return null;
    var list;
    var rank;
    // 含中日韩字符：按简体/繁体直接匹配
    if (hasCJK(query)) {
      list = TERMS.filter(function (r) {
        return r.s.indexOf(query) !== -1 || r.t.indexOf(query) !== -1;
      });
      rank = function (r) {
        if (r.s === query || r.t === query) return 0;
        if (r.s.indexOf(query) === 0 || r.t.indexOf(query) === 0) return 1;
        return 2;
      };
    } else {
      // 其余（含带声调拼音，如 jīng luò）：同时尝试拼音与英文
      var lq = query.toLowerCase().replace(/\s+/g, " ");
      var pq = normalizePinyin(query);
      var idx = {};
      list = TERMS.filter(function (r, i) {
        if (pq && PINYIN_INDEX[i].indexOf(pq) !== -1) { idx[r.id] = i; return true; }
        if (lq && (
          r.who.toLowerCase().indexOf(lq) !== -1 ||
          r.pmph.toLowerCase().indexOf(lq) !== -1 ||
          r.wfcms.toLowerCase().indexOf(lq) !== -1 ||
          r.ei.toLowerCase().indexOf(lq) !== -1
        )) { idx[r.id] = i; return true; }
        return false;
      });
      rank = function (r) {
        var i = idx[r.id];
        if ((pq && PINYIN_INDEX[i] === pq) ||
          [r.who, r.pmph, r.wfcms].some(function (v) { return v.toLowerCase() === lq; })) return 0;
        if (pq && PINYIN_INDEX[i].indexOf(pq) === 0) return 1;
        return 2;
      };
    }
    // 稳定排序：同一档内保持数据原有顺序
    return list.map(function (r, i) { return { r: r, k: rank(r), i: i }; })
      .sort(function (a, b) { return a.k - b.k || a.i - b.i; })
      .map(function (x) { return x.r; });
  }

  function isExact(r, q) {
    var query = (q || "").trim();
    if (!query) return false;
    if (hasCJK(query)) return r.s === query || r.t === query;
    var lq = query.toLowerCase().replace(/\s+/g, " ");
    return normalizePinyin(r.p) === normalizePinyin(query) ||
      [r.who, r.pmph, r.wfcms].some(function (v) { return v.toLowerCase() === lq; });
  }

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* ---------- 类别小图标（本文件自带的固定图形，不含任何外部或模型文本） ---------- */
  var ICONS = {
    jingluo: '<path d="M12 3v18"/><path d="M12 8c-4 1-6 4-6 8"/><path d="M12 12c4 1 5 4 5 7"/><circle cx="12" cy="8" r="1"/><circle cx="6" cy="16" r="1"/>',
    leaf: '<path d="M5 19C5 10 11 5 19 5c0 8-5 14-14 14z"/><path d="M5 19 13 11"/>',
    pot: '<path d="M6 9h12l-1 9a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3z"/><path d="M9 9V6h6v3M4 9h16"/>',
    needle: '<path d="M6 20 18 4"/><circle cx="18" cy="4" r="1.5"/><path d="M5 21l2-2"/>',
    moxa: '<rect x="9" y="10" width="6" height="11" rx="2"/><path d="M12 10c-2-2 0-4 0-6 2 2 2 4 0 6z"/>',
    eye: '<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>',
    pulse: '<path d="M3 13h4l2-5 3 9 2-6 2 2h5"/>',
    talk: '<path d="M4 5h16v11H9l-5 4z"/>',
    yinyang: '<circle cx="12" cy="12" r="9"/><path d="M12 3a4.5 4.5 0 0 1 0 9 4.5 4.5 0 0 0 0 9"/>',
    scale: '<path d="M12 4v4M5 8h14"/><path d="M5 8l-2 6h4zM19 8l-2 6h4z"/><path d="M12 8v12M9 20h6"/>',
    wind: '<path d="M3 9h11a3 3 0 1 0-3-3"/><path d="M3 15h15a3 3 0 1 1-3 3"/>',
    hand: '<path d="M7 12V6a1.5 1.5 0 0 1 3 0v5M10 11V4.5a1.5 1.5 0 0 1 3 0V11M13 11V6a1.5 1.5 0 0 1 3 0v7c0 4-2 7-6 7-3 0-5-2-6-5l-1-3a1.5 1.5 0 0 1 3-1l1 2"/>',
    drop: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>',
    body: '<circle cx="12" cy="5" r="2"/><path d="M12 7v7M8 10h8M12 14l-3 7M12 14l3 7"/>',
    book: '<path d="M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1z"/><path d="M12 6v14"/>'
  };
  function iconKey(cn) {
    if (/经络|穴位/.test(cn)) return "jingluo";
    if (/中药/.test(cn)) return "leaf";
    if (/方剂|拔罐/.test(cn)) return "pot";
    if (/针/.test(cn)) return "needle";
    if (/灸/.test(cn)) return "moxa";
    if (/望诊/.test(cn)) return "eye";
    if (/切诊/.test(cn)) return "pulse";
    if (/诊/.test(cn)) return "talk";
    if (/阴阳/.test(cn)) return "yinyang";
    if (/辨证/.test(cn)) return "scale";
    if (/病因|病机/.test(cn)) return "wind";
    if (/治|推拿/.test(cn)) return "hand";
    if (/气血|津液/.test(cn)) return "drop";
    if (/藏象|形体/.test(cn)) return "body";
    return "book";
  }
  function iconSvg(key, cls) {
    return '<svg class="' + cls + '" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[key] + "</svg>";
  }

  /* ---------- 检索结果渲染（来源分列，空值写明“本数据无记录”） ---------- */
  var SOURCES = [
    { key: "who", dot: "dot-who" },
    { key: "pmph", dot: "dot-pmph", draft: true },
    { key: "wfcms", dot: "dot-wfcms" }
  ];

  /* ---------- 穴位编号说明：界面注释（固定对照表），不是来源记录，不改数据 ---------- */
  var ACU_GROUPS = {
    LU: ["m", "手太阴肺经", "Lung Meridian of Hand-Taiyin"],
    LI: ["m", "手阳明大肠经", "Large Intestine Meridian of Hand-Yangming"],
    ST: ["m", "足阳明胃经", "Stomach Meridian of Foot-Yangming"],
    SP: ["m", "足太阴脾经", "Spleen Meridian of Foot-Taiyin"],
    HT: ["m", "手少阴心经", "Heart Meridian of Hand-Shaoyin"],
    SI: ["m", "手太阳小肠经", "Small Intestine Meridian of Hand-Taiyang"],
    BL: ["m", "足太阳膀胱经", "Bladder Meridian of Foot-Taiyang"],
    KI: ["m", "足少阴肾经", "Kidney Meridian of Foot-Shaoyin"],
    PC: ["m", "手厥阴心包经", "Pericardium Meridian of Hand-Jueyin"],
    TE: ["m", "手少阳三焦经", "Triple Energizer Meridian of Hand-Shaoyang"],
    GB: ["m", "足少阳胆经", "Gallbladder Meridian of Foot-Shaoyang"],
    LR: ["m", "足厥阴肝经", "Liver Meridian of Foot-Jueyin"],
    GV: ["m", "督脉", "Governor Vessel"],
    CV: ["m", "任脉", "Conception Vessel"],
    DU: ["m", "督脉", "Governor Vessel", "GV"],
    RN: ["m", "任脉", "Conception Vessel", "CV"],
    SJ: ["m", "手少阳三焦经", "Triple Energizer Meridian of Hand-Shaoyang", "TE"],
    LV: ["m", "足厥阴肝经", "Liver Meridian of Foot-Jueyin", "LR"],
    "EX-HN": ["x", "头颈部奇穴", "extra points of head and neck"],
    "EX-CA": ["x", "胸腹部奇穴", "extra points of chest and abdomen"],
    "EX-B": ["x", "背部奇穴", "extra points of back"],
    "EX-UE": ["x", "上肢奇穴", "extra points of upper extremities"],
    "EX-LE": ["x", "下肢奇穴", "extra points of lower extremities"],
    MS: ["s", "头针", "scalp acupuncture"],
    HX: ["e", "耳轮", "helix"],
    SF: ["e", "耳舟", "scapha"],
    AH: ["e", "对耳轮", "antihelix"],
    TF: ["e", "三角窝", "triangular fossa"],
    TG: ["e", "耳屏", "tragus"],
    AT: ["e", "对耳屏", "antitragus"],
    CO: ["e", "耳甲", "concha"],
    LO: ["e", "耳垂", "ear lobe"],
    P: ["e", "耳背", "posterior surface of the auricle"],
    R: ["e", "耳根", "auricular root"],
  };
  var ACU_RE = /\b(EX-(?:HN|CA|B|UE|LE)|LU|LI|ST|SP|HT|SI|BL|KI|PC|TE|GB|LR|GV|CV|DU|RN|SJ|LV|MS|HX|SF|AH|TF|TG|AT|CO|LO|P|R)[ -]?(\d{1,3})(?!\d)/g;
  function acuNotes(r) {
    var out = [], seen = {};
    [r.who, r.pmph, r.wfcms].forEach(function (v) {
      var m;
      ACU_RE.lastIndex = 0;
      while ((m = ACU_RE.exec(v || ""))) {
        var code = m[1] + " " + Number(m[2]);
        if (seen[code]) continue;
        seen[code] = true;
        out.push(t("acuItem")(m[1], Number(m[2]), ACU_GROUPS[m[1]]));
      }
    });
    return out;
  }
  function acuNoteHtml(r) {
    var notes = acuNotes(r);
    if (!notes.length) return "";
    return '<div class="acu-line"><span class="acu-tag">' + esc(t("acuLabel")) + "</span>" + esc(notes.join(t("acuSep"))) + "</div>";
  }
  function acuNoteNode(r) {
    var notes = acuNotes(r);
    if (!notes.length) return null;
    var line = document.createElement("div");
    line.className = "acu-line";
    var tag = document.createElement("span");
    tag.className = "acu-tag";
    tag.textContent = t("acuLabel");
    line.appendChild(tag);
    line.appendChild(document.createTextNode(notes.join(t("acuSep"))));
    return line;
  }

  /* ---------- 译名差异高亮：只改显示，不改数据 ----------
   * 把各家译名切成词与符号；某个词在其他任一有记录的来源里找不到（按出现次数比），就标为不同；
   * 只是大小写不同的单独标为「大小写不同」；只差空格的另加一行说明。 */
  var DIFF_TOK = /[A-Za-z0-9\u00C0-\u024F'’\-]+|\s+|[^\sA-Za-z0-9\u00C0-\u024F'’\-]/g;
  function diffMarks(r) {
    var keys = SOURCES.map(function (s) { return s.key; }).filter(function (k) { return r[k]; });
    if (keys.length < 2) return null;
    if (keys.every(function (k) { return r[k] === r[keys[0]]; })) return null;
    var toks = {}, exact = {}, lower = {};
    keys.forEach(function (k) {
      toks[k] = r[k].match(DIFF_TOK) || [];
      exact[k] = {}; lower[k] = {};
      toks[k].forEach(function (w) {
        if (/^\s+$/.test(w)) return;
        exact[k][w] = (exact[k][w] || 0) + 1;
        var l = w.toLowerCase();
        lower[k][l] = (lower[k][l] || 0) + 1;
      });
    });
    var out = { any: false };
    keys.forEach(function (k) {
      var seenE = {}, seenL = {};
      out[k] = toks[k].map(function (w) {
        if (/^\s+$/.test(w)) return { t: w, k: "" };
        var l = w.toLowerCase();
        seenE[w] = (seenE[w] || 0) + 1;
        seenL[l] = (seenL[l] || 0) + 1;
        var others = keys.filter(function (o) { return o !== k; });
        var eShared = others.every(function (o) { return (exact[o][w] || 0) >= seenE[w]; });
        var lShared = others.every(function (o) { return (lower[o][l] || 0) >= seenL[l]; });
        var kind = eShared ? "" : (lShared ? "case" : "diff");
        if (kind) out.any = true;
        return { t: w, k: kind };
      });
    });
    return out;
  }
  function diffHtml(parts) {
    return parts.map(function (p) {
      return p.k ? '<mark class="dif dif-' + p.k + '" title="' + esc(t(p.k === "case" ? "difCaseTip" : "difTip")) + '">' + esc(p.t) + "</mark>" : esc(p.t);
    }).join("");
  }
  function diffFill(el, parts) {
    parts.forEach(function (p) {
      if (!p.k) { el.appendChild(document.createTextNode(p.t)); return; }
      var m = document.createElement("mark");
      m.className = "dif dif-" + p.k;
      m.title = t(p.k === "case" ? "difCaseTip" : "difTip");
      m.textContent = p.t;
      el.appendChild(m);
    });
  }

  function sourceRowsHtml(r) {
    var dm = state.diffHl ? diffMarks(r) : null;
    return '<div class="src-list">' + SOURCES.map(function (s) {
      var v = r[s.key];
      var tag = '<span class="src-tag"><i class="' + s.dot + '"></i>' + esc(t(s.key)) +
        (s.draft ? ' <span class="draft">' + esc(t("pmphDraft")) + "</span>" : "") + "</span>";
      if (!v) return '<div class="src-row">' + tag + '<span class="src-missing">— ' + esc(t("missing")) + "</span><span></span></div>";
      return '<div class="src-row">' + tag + '<span class="src-en">' + (dm ? diffHtml(dm[s.key]) : esc(v)) + "</span>" +
        '<span class="row-acts"><button type="button" class="copy-btn ipa-btn" aria-expanded="false" data-ipa="' + esc(v) + '">' + esc(t("ipa")) + "</button>" +
        '<button type="button" class="copy-btn" data-copy="' + esc(v) + '">' + esc(t("copy")) + "</button></span></div>";
    }).join("") + (dm && !dm.any ? '<div class="dif-note">' + esc(t("difSpaceOnly")) + "</div>" : "") + acuNoteHtml(r) + "</div>";
  }

  /* ---------- 我的词表（收藏）：只存词条编号与收藏时间，存在本浏览器 localStorage ---------- */
  var TERM_BY_ID = {};
  TERMS.forEach(function (r) { TERM_BY_ID[r.id] = r; });
  var FAV_KEY = "qh_fav_v1";
  function loadFavs() {
    try {
      var list = JSON.parse(localStorage.getItem(FAV_KEY) || "[]");
      return Array.isArray(list) ? list.filter(function (f) { return f && typeof f.id === "string" && TERM_BY_ID[f.id]; }) : [];
    } catch (e) { return []; }
  }
  function favSet() {
    var set = {};
    loadFavs().forEach(function (f) { set[f.id] = f; });
    return set;
  }
  function isFav(id) { return !!favSet()[id]; }
  function toggleFav(id) {
    if (!TERM_BY_ID[id]) return;
    var list = loadFavs();
    var had = list.some(function (f) { return f.id === id; });
    if (had) list = list.filter(function (f) { return f.id !== id; });
    else list.unshift({ id: id, at: Date.now() });
    try { localStorage.setItem(FAV_KEY, JSON.stringify(list)); } catch (e) { showToast(t("copyFail")); return; }
    showToast(had ? t("favRemoved") : t("favAdded"));
    if (state.favView) renderResults(); else markFavCards();
    if (!had) {   // 新收藏的卡片盖一下印
      var card = document.querySelector('#results .term-card[data-id="' + id.replace(/["\\]/g, "") + '"]');
      if (card) card.classList.add("stamping");
    }
    updateFavButton();
    renderContextBar();
  }
  function markFavCards() {
    var set = favSet();
    Array.prototype.forEach.call(document.querySelectorAll("#results .term-card"), function (c) {
      var on = !!set[c.getAttribute("data-id")];
      c.classList.toggle("is-fav", on);
      var b = c.querySelector("[data-fav]");
      if (b) { b.textContent = on ? t("faved") : t("fav"); b.setAttribute("aria-pressed", on ? "true" : "false"); }
    });
  }
  function updateFavButton() {
    var n = loadFavs().length;
    $("fav-count").textContent = n ? String(n) : "";
    $("btn-favs").setAttribute("aria-pressed", state.favView ? "true" : "false");
  }
  function setFavView(on) {
    if (on && batch.on) setBatchMode(false);
    state.favView = !!on;
    updateFavButton();
    renderResults();
  }
  function csvCell(v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; }
  function exportFavs(list, baseName) {
    var set = favSet();
    var rows = [t("exportHead")];
    list.forEach(function (r) {
      var f = set[r.id];
      var d = f ? new Date(f.at) : null;
      rows.push([r.s, r.t, r.p, r.cn + (r.cc ? " / " + r.cc : ""),
        r.who || t("missing"), r.pmph || t("missing"), r.wfcms || t("missing"), r.ei || t("missing"),
        d ? fmtTime(d.getTime()) : "",
        termLink(r)]);
    });
    var csv = "﻿" + rows.map(function (row) { return row.map(csvCell).join(","); }).join("\r\n") + "\r\n";
    downloadFile(csv, (baseName || t("exportName")) + "-" + dateStamp() + ".csv", "text/csv;charset=utf-8");
    showToast(t("exported")(list.length));
    return csv;
  }
  function dateStamp() { var d = new Date(); return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()); }
  function fmtTime(ms) { var d = new Date(ms); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }
  function downloadFile(text, name, type) {
    var blob = new Blob([text], { type: type });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  /* ---------- 备份与换设备：我的词表 + 查询历史 导出为一个 JSON 文件；导入时合并，不删除现有内容；不含 API Key ---------- */
  var BACKUP_MAX_BYTES = 20 * 1024 * 1024;
  function exportBackup() {
    var data = {
      app: "qihuang", type: "backup", version: 1, exportedAt: new Date().toISOString(),
      note: "岐黄网站备份：我的词表与查询历史。不含 API Key。",
      favorites: loadFavs(),
      history: loadHistory(),
    };
    downloadFile(JSON.stringify(data, null, 1), t("backupName") + "-" + dateStamp() + ".json", "application/json");
    $("backup-msg").textContent = t("backupDone")(data.favorites.length, data.history.length);
    return data;
  }
  function isStr(v) { return typeof v === "string"; }
  function cleanHistoryEntry(e) {
    if (!e || !isStr(e.id) || !e.id || !Array.isArray(e.msgs)) return null;
    var msgs = e.msgs.filter(function (m) { return m && (m.r === "user" || m.r === "assistant") && isStr(m.c); })
      .map(function (m) { return { r: m.r, c: m.c }; });
    if (!msgs.length) return null;
    var num = function (v) { return typeof v === "number" && isFinite(v) ? v : 0; };
    return {
      id: e.id, created: num(e.created) || num(e.updated), updated: num(e.updated) || num(e.created),
      termId: isStr(e.termId) && TERM_BY_ID[e.termId] ? e.termId : "",
      s: isStr(e.s) ? e.s : "", tr: isStr(e.tr) ? e.tr : "", p: isStr(e.p) ? e.p : "", cn: isStr(e.cn) ? e.cn : "",
      msgs: msgs,
    };
  }
  function importBackupText(text) {
    var data;
    try { data = JSON.parse(text); } catch (e) { return { error: t("backupBad") }; }
    if (!data || data.app !== "qihuang" || data.type !== "backup") return { error: t("backupBad") };
    // 我的词表：并集，只收数据集中存在的编号；同一编号保留较早的收藏时间
    var favs = loadFavs(), byId = {};
    favs.forEach(function (f) { byId[f.id] = f; });
    var favAdded = 0;
    (Array.isArray(data.favorites) ? data.favorites : []).forEach(function (f) {
      if (!f || !isStr(f.id) || !TERM_BY_ID[f.id] || byId[f.id]) return;
      byId[f.id] = { id: f.id, at: typeof f.at === "number" && isFinite(f.at) ? f.at : Date.now() };
      favs.push(byId[f.id]);
      favAdded += 1;
    });
    favs.sort(function (a, b) { return b.at - a.at; });
    // 查询历史：按编号合并；同一段对话保留更新时间较晚的一份
    var hist = loadHistory(), hById = {};
    hist.forEach(function (e) { hById[e.id] = e; });
    var hAdded = 0, hUpdated = 0;
    (Array.isArray(data.history) ? data.history : []).forEach(function (raw) {
      var e = cleanHistoryEntry(raw);
      if (!e) return;
      var old = hById[e.id];
      if (!old) { hist.push(e); hById[e.id] = e; hAdded += 1; }
      else if (e.updated > old.updated) { hist[hist.indexOf(old)] = e; hById[e.id] = e; hUpdated += 1; }
    });
    try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch (err) { return { error: t("backupFull") }; }
    storeHistory(hist);
    updateFavButton();
    renderResults();
    renderContextBar();
    if (!$("history-panel").classList.contains("hidden")) renderHistory();
    return { favAdded: favAdded, hAdded: hAdded, hUpdated: hUpdated };
  }
  function importBackupFile(file) {
    var msg = $("backup-msg");
    if (!file) return;
    if (file.size > BACKUP_MAX_BYTES) { msg.textContent = t("backupBad"); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var res = importBackupText(String(reader.result || ""));
      msg.textContent = res.error ? res.error : t("backupImported")(res.favAdded, res.hAdded, res.hUpdated);
    };
    reader.onerror = function () { msg.textContent = t("backupBad"); };
    reader.readAsText(file);
  }

  /* 单段对话导出成文字：来源记录与模型生成内容分开标注 */
  function conversationText(e) {
    var L = [t("convTitle"), ""];
    var r = e.termId ? TERM_BY_ID[e.termId] : null;
    L.push(t("convTerm") + (e.s ? e.s + (e.tr && e.tr !== e.s ? " " + e.tr : "") + (e.p ? "（" + e.p + (e.cn ? " · " + e.cn : "") + "）" : "") : t("noTermGroup")));
    L.push(t("convTime") + fmtTime(e.created) + (e.updated !== e.created ? " — " + fmtTime(e.updated) : ""));
    if (r) {
      L.push("", t("convSources"));
      L.push("WHO: " + (r.who || t("missing")));
      L.push("PMPH（" + t("pmphDraft") + "）: " + (r.pmph || t("missing")));
      L.push("WFCMS: " + (r.wfcms || t("missing")));
      L.push(t("convLink") + termLink(r));
    }
    L.push("", "————————");
    e.msgs.forEach(function (m) {
      L.push("", (m.r === "user" ? t("roleUser") : t("roleAssistant")) + "：", m.r === "assistant" ? plainReply(m.c) : m.c);
    });
    L.push("", "————————", t("chatDisclaimer"));
    return L.join("\n") + "\n";
  }
  function exportConversation(id) {
    var e = loadHistory().filter(function (x) { return x.id === id; })[0];
    if (!e) return null;
    var text = conversationText(e);
    downloadFile("\ufeff" + text, t("convName") + "-" + (e.s || t("noTermGroup")).replace(/[\\/:*?"<>|;\s]+/g, "") + "-" + dateStamp() + ".txt", "text/plain;charset=utf-8");
    showToast(t("convDone"));
    return text;
  }
  function openBackup() {
    openSettings();
    $("backup-msg").textContent = "";
    var sec = $("backup-title");
    if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: "start" });
  }

  /* ---------- 译名差异统计：只用本地数据集计算，不改数据 ---------- */
  var STAT_KEYS = ["diff", "only", "same", "none"];
  // 与 renderingStatus 同一口径：有记录的来源逐字比较（含大小写与标点）
  function statusCode(r) {
    var have = [r.who, r.pmph, r.wfcms].filter(function (v) { return v; });
    if (!have.length) return "none";
    if (have.length === 1) return "only";
    for (var i = 1; i < have.length; i++) if (have[i] !== have[0]) return "diff";
    return "same";
  }
  var STATS = null;
  function computeStats() {
    if (STATS) return STATS;
    var total = { n: 0, diff: 0, only: 0, same: 0, none: 0 }, cats = [], byCat = {};
    var cover = { who: 0, pmph: 0, wfcms: 0 };
    var pairs = [["who", "pmph"], ["who", "wfcms"], ["pmph", "wfcms"]].map(function (p) { return { a: p[0], b: p[1], both: 0, same: 0 }; });
    TERMS.forEach(function (r) {
      var k = statusCode(r);
      total.n += 1; total[k] += 1;
      if (!byCat[r.cn]) { byCat[r.cn] = { cn: r.cn, n: 0, diff: 0, only: 0, same: 0, none: 0 }; cats.push(byCat[r.cn]); }
      byCat[r.cn].n += 1; byCat[r.cn][k] += 1;
      ["who", "pmph", "wfcms"].forEach(function (f) { if (r[f]) cover[f] += 1; });
      pairs.forEach(function (p) { if (r[p.a] && r[p.b]) { p.both += 1; if (r[p.a] === r[p.b]) p.same += 1; } });
    });
    STATS = { total: total, cats: cats, cover: cover, pairs: pairs };
    return STATS;
  }
  function pct(a, b) { return b ? Math.round(a / b * 1000) / 10 : 0; }
  function pctText(a, b) { var v = pct(a, b); return (a > 0 && v === 0 ? "<0.1" : String(v)) + "%"; }
  function nUnit(n) { return n + (t("statUnit") ? " " + t("statUnit") : ""); }
  var statsUI = { sort: "diff" };
  function statTip(el, label, value) { el.setAttribute("data-tip-label", label); el.setAttribute("data-tip-value", value); el.setAttribute("aria-label", value + " " + label); }
  function renderStats() {
    var S = computeStats(), T = S.total;
    $("stats-lead").textContent = t("statsLead")(T.n);
    // 1. 总体：高分段条
    var seg = $("stat-seg");
    seg.innerHTML = "";
    STAT_KEYS.forEach(function (k) {
      if (!T[k]) return;
      var b = document.createElement("button");
      b.type = "button";
      b.className = "seg-block seg-" + k;
      b.style.flexGrow = String(T[k]);
      b.setAttribute("data-stat", k);
      var share = pct(T[k], T.n);
      if (share >= 8) { var lab = document.createElement("span"); lab.textContent = share + "%"; b.appendChild(lab); }
      statTip(b, t("stat_" + k), nUnit(T[k]) + "（" + pctText(T[k], T.n) + "）");
      seg.appendChild(b);
    });
    var leg = $("stat-legend");
    leg.innerHTML = "";
    STAT_KEYS.forEach(function (k) {
      var it = document.createElement("button");
      it.type = "button";
      it.className = "legend-item";
      it.setAttribute("data-stat", k);
      var sw = document.createElement("i");
      sw.className = "swatch seg-" + k;
      it.appendChild(sw);
      var nm = document.createElement("span");
      nm.textContent = t("stat_" + k);
      it.appendChild(nm);
      var num = document.createElement("b");
      num.textContent = nUnit(T[k]) + (pct(T[k], T.n) < 8 ? "（" + pctText(T[k], T.n) + "）" : "");
      it.appendChild(num);
      leg.appendChild(it);
    });
    $("stat-defs").textContent = t("statDefs");
    // 2. 按类别
    Array.prototype.forEach.call(document.querySelectorAll("[data-stat-sort]"), function (b) {
      var on = b.getAttribute("data-stat-sort") === statsUI.sort;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var cats = S.cats.slice();
    if (statsUI.sort === "diff") cats.sort(function (a, b) { return b.diff / b.n - a.diff / a.n || b.n - a.n; });
    else if (statsUI.sort === "n") cats.sort(function (a, b) { return b.n - a.n; });
    var tb = $("stat-table-body");
    tb.innerHTML = "";
    cats.forEach(function (c) {
      var tr = document.createElement("tr");
      var td = document.createElement("td");
      td.className = "st-cat";
      td.textContent = c.cn;
      tr.appendChild(td);
      td = document.createElement("td");
      td.className = "st-num";
      td.textContent = String(c.n);
      tr.appendChild(td);
      td = document.createElement("td");
      td.className = "st-bar";
      var bar = document.createElement("div");
      bar.className = "seg-thin";
      STAT_KEYS.forEach(function (k) {
        if (!c[k]) return;
        var sp = document.createElement("span");
        sp.className = "seg-" + k;
        sp.style.flexGrow = String(c[k]);
        statTip(sp, c.cn + " · " + t("stat_" + k), nUnit(c[k]) + "（" + pctText(c[k], c.n) + "）");
        bar.appendChild(sp);
      });
      td.appendChild(bar);
      tr.appendChild(td);
      STAT_KEYS.forEach(function (k) {
        var cell = document.createElement("td");
        cell.className = "st-num st-col-" + k;
        if (c[k]) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "st-link";
          b.setAttribute("data-stat", k);
          b.setAttribute("data-cat", c.cn);
          b.textContent = c[k] + (k === "diff" ? "（" + pct(c[k], c.n) + "%）" : "");
          b.setAttribute("aria-label", c.cn + " " + t("stat_" + k) + " " + c[k]);
          cell.appendChild(b);
        } else cell.textContent = "0";
        tr.appendChild(cell);
      });
      tb.appendChild(tr);
    });
    // 3. 两两比较与收录情况
    var pr = $("stat-pairs");
    pr.innerHTML = "";
    S.pairs.slice().sort(function (a, b) { return b.same / b.both - a.same / a.both; }).forEach(function (p) {
      var row = document.createElement("div");
      row.className = "pair-row";
      var nm = document.createElement("span");
      nm.className = "pair-name";
      nm.textContent = t(p.a) + " — " + t(p.b);
      row.appendChild(nm);
      var track = document.createElement("div");
      track.className = "pair-track";
      var fill = document.createElement("div");
      fill.className = "pair-fill";
      fill.style.width = pct(p.same, p.both) + "%";
      statTip(fill, t("statPairTip")(t(p.a), t(p.b)), pct(p.same, p.both) + "%（" + p.same + " / " + p.both + "）");
      track.appendChild(fill);
      row.appendChild(track);
      var val = document.createElement("span");
      val.className = "pair-val";
      val.textContent = pct(p.same, p.both) + "%";
      row.appendChild(val);
      var sub = document.createElement("span");
      sub.className = "pair-sub";
      sub.textContent = t("statPairSub")(p.both, p.same);
      row.appendChild(sub);
      pr.appendChild(row);
    });
    $("stat-cover").textContent = t("statCover")(S.cover.who, S.cover.pmph, S.cover.wfcms, T.n);
  }
  function openStats() {
    closeIntro();
    renderStats();
    openModalEl("stats-modal");
  }
  function closeStats() { closeModalEl("stats-modal"); hideTip(); }
  // 从统计页点进来：结果区按「译名情况」（及类别）筛选
  function applyStatFilter(k, cn) {
    closeStats();
    if (batch.on) setBatchMode(false);
    state.favView = false;
    state.statFilter = k;
    state.category = cn || "";
    $("category-select").value = state.category;
    state.query = "";
    $("search-input").value = "";
    updateFavButton();
    renderResults();
    setView("search");
    var sp = document.querySelector(".search-panel");
    if (sp) sp.scrollTop = 0;
  }
  function clearStatFilter() { state.statFilter = ""; renderResults(); }
  function exportStats() {
    var S = computeStats(), T = S.total;
    var head = t("statCsvHead");
    var rows = [head];
    rows.push([t("statAll"), T.n, T.diff, pct(T.diff, T.n) + "%", T.only, T.same, T.none]);
    S.cats.forEach(function (c) { rows.push([c.cn, c.n, c.diff, pct(c.diff, c.n) + "%", c.only, c.same, c.none]); });
    rows.push([]);
    rows.push(t("statCsvPairHead"));
    S.pairs.forEach(function (p) { rows.push([t(p.a) + " — " + t(p.b), p.both, p.same, pct(p.same, p.both) + "%"]); });
    rows.push([]);
    rows.push([t("statDefs")]);
    var csv = "\ufeff" + rows.map(function (row) { return row.map(csvCell).join(","); }).join("\r\n") + "\r\n";
    downloadFile(csv, t("statCsvName") + "-" + dateStamp() + ".csv", "text/csv;charset=utf-8");
    showToast(t("statExported"));
    return csv;
  }
  // 悬停 / 键盘聚焦提示：数值在前，名称在后；全部用 textContent
  function showTip(el) {
    var tip = $("stat-tip");
    tip.innerHTML = "";
    var v = document.createElement("b");
    v.textContent = el.getAttribute("data-tip-value");
    var l = document.createElement("span");
    l.textContent = el.getAttribute("data-tip-label");
    tip.appendChild(v);
    tip.appendChild(l);
    tip.classList.remove("hidden");
    var r = el.getBoundingClientRect(), box = $("stats-modal").querySelector(".stats-modal").getBoundingClientRect();
    tip.style.left = Math.max(4, Math.min(r.left - box.left + r.width / 2, box.width - 4)) + "px";
    tip.style.top = (r.top - box.top + $("stats-modal").querySelector(".stats-modal").scrollTop - 6) + "px";
  }
  function hideTip() { var tip = $("stat-tip"); if (tip) tip.classList.add("hidden"); }

  /* ---------- 词条链接：地址栏 #t=编号；打开带编号的链接即定位到该词条 ---------- */
  function pageBase() { return location.href.split(/[?#]/)[0]; }
  function termLink(r) { return pageBase() + "#t=" + encodeURIComponent(r.id); }
  var linkReady = false;   // 启动时先读链接里的编号，读完之前不改地址栏
  function syncHash() {
    if (!linkReady) return;
    var want = chat.term ? "#t=" + encodeURIComponent(chat.term.id) : "";
    if ((location.hash || "") === want) return;
    try { history.replaceState(null, "", location.pathname + location.search + want); } catch (e) {}
  }
  function openFromLink() {
    var m = /^#t=([^&]*)/.exec(location.hash || "");
    if (!m) return false;
    var id;
    try { id = decodeURIComponent(m[1]); } catch (e) { id = ""; }
    var r = TERM_BY_ID[id];
    if (!r) { showToast(t("linkBad")); syncHash(); return false; }
    if (batch.on) setBatchMode(false);
    state.favView = false;
    state.statFilter = "";
    state.category = "";
    $("category-select").value = "";
    $("search-input").value = r.s;
    state.query = r.s;
    updateFavButton();
    renderResults();
    selectTerm(r.id, true);
    return true;
  }

  function renderResults() {
    if (batch.on) { $("fav-bar").classList.add("hidden"); $("stat-bar").classList.add("hidden"); renderBatchResults(); return; }
    var results = $("results");
    var emptyState = $("empty-state");
    var countEl = $("result-count");
    results.innerHTML = "";

    var favs = state.favView ? loadFavs() : null;
    var list;
    if (favs) {
      var inFav = favSet();
      list = state.query ? (search(state.query) || []).filter(function (r) { return inFav[r.id]; })
        : favs.map(function (f) { return TERM_BY_ID[f.id]; });
    } else {
      list = state.query ? search(state.query) : null;
    }
    if (state.category) {
      list = (list || TERMS).filter(function (r) { return r.cn === state.category; });
    }
    if (state.statFilter) {
      list = (list || TERMS).filter(function (r) { return statusCode(r) === state.statFilter; });
    }
    $("stat-bar").classList.toggle("hidden", !state.statFilter);
    $("dif-legend").classList.add("hidden");
    if (state.statFilter) $("stat-bar-text").textContent = t("statFilterLabel")(t("stat_" + state.statFilter), state.category);
    $("fav-bar").classList.toggle("hidden", !favs);
    $("btn-export").disabled = !(list && list.length);
    lastShownList = list || [];

    if (!favs && !state.query && !state.category && !state.statFilter) {
      countEl.textContent = "";
      emptyState.textContent = t("noInput");
      emptyState.classList.remove("hidden");
      return;
    }
    if (!list || list.length === 0) {
      countEl.textContent = favs ? (favs.length ? t("favCount")(0, favs.length) : "") : t("resultCount")(0, TERMS.length, pagingOn());
      emptyState.textContent = favs ? (favs.length ? t("favNoMatch") : t("favEmpty")) : t("noResult");
      emptyState.classList.remove("hidden");
      return;
    }
    countEl.textContent = favs ? t("favCount")(list.length, favs.length) : t("resultCount")(list.length, TERMS.length, pagingOn());
    emptyState.classList.add("hidden");
    $("dif-legend").classList.toggle("hidden", !state.diffHl);

    var favOn = favs ? inFav : favSet();
    var limit = showLimit(["q", state.query, state.category, state.favView, state.statFilter].join("|"), list.length);
    results.innerHTML = list.slice(0, limit).map(function (r) {
      return termCardHtml(r, { fav: !!favOn[r.id], exact: isExact(r, state.query) });
    }).join("") + moreButtonHtml(list.length, limit);
  }
  // 结果条数上限：普通模式最多 200 条；专注阅读分批模式先 10 条，点「再显示」每次加 10 条（换了检索条件就从 10 条重新开始）
  function showLimit(key, total) {
    if (!pagingOn()) return MAX_SHOW;
    if (paging.key !== key) { paging.key = key; paging.n = PAGE_STEP; }
    return Math.min(paging.n, total);
  }
  function moreButtonHtml(total, shown) {
    if (!pagingOn() || shown >= total) return "";
    return '<button type="button" class="ghost-btn more-btn" data-more="1">' + esc(t("showMore")(Math.min(PAGE_STEP, total - shown), total - shown)) + "</button>";
  }

  /* 词条卡（检索、我的词表、批量查词共用）。所有文本先 esc，数据来自本地数据集 */
  function termCardHtml(r, o) {
    var sel = chat.term && chat.term.id === r.id;
    var h = '<article class="term-card' + (sel ? " is-selected" : "") + (o.fav ? " is-fav" : "") + '" data-id="' + esc(r.id) + '">';
    h += '<div class="term-head">';
    h += '<span class="term-zh">' + esc(r.s) + "</span>";
    if (r.t && r.t !== r.s) h += '<span class="term-zh-trad">' + esc(r.t) + "</span>";
    if (r.p) h += '<span class="term-pinyin">' + esc(r.p) + "</span>";
    if (o.exact) h += '<span class="exact-badge">' + esc(t("exact")) + "</span>";
    if (o.times) h += '<span class="times-badge">' + esc(t("batchTimes")(o.times)) + "</span>";
    h += '<span class="term-cat">' + iconSvg(iconKey(r.cn), "cat-icon") + esc(r.cn) + "</span>";
    h += "</div>";
    h += sourceRowsHtml(r);
    h += '<div class="card-foot"><span class="fav-stamp" aria-hidden="true">' + esc(t("stamp")) + "</span>" +
      '<button class="btn-mini" type="button" data-fav="' + esc(r.id) + '" aria-pressed="' + (o.fav ? "true" : "false") + '">' + esc(o.fav ? t("faved") : t("fav")) + "</button>" +
      '<button class="btn-mini" type="button" data-link="' + esc(r.id) + '">' + esc(t("copyLink")) + "</button>" +
      '<button class="btn-detail" type="button" data-detail="' + esc(r.id) + '">' + esc(t("askAbout")) + "</button></div>";
    h += "</article>";
    return h;
  }

  /* ---------- 批量查词：粘贴一段中文，按最长匹配从左到右找出数据集收录的术语 ---------- */
  var BATCH_MAX_CHARS = 20000;
  var batch = { on: false, single: false, result: null };
  var BATCH_INDEX = null, BATCH_MAXLEN = 1;
  // 词条名 → 可匹配的写法：简体与繁体；按「;，、,/」拆开的各个别名；括号里的部分既可省略也可保留（如「针灸(学)」→ 针灸、针灸学）
  function batchKeys(name) {
    var out = [];
    String(name || "").split(/[;；，,、]/).forEach(function (part) {
      part = part.trim();
      if (!part) return;
      var base = part.replace(/[（(\[][^）)\]]*[）)\]]/g, "");
      var full = part.replace(/[（()）\[\]]/g, "");
      [base, full].forEach(function (k) {
        if (/^[\u3400-\u9fff\uf900-\ufaff0-9]+$/.test(k) && /[\u3400-\u9fff\uf900-\ufaff]/.test(k)) out.push(k);
      });
    });
    return out;
  }
  function batchIndex() {
    if (BATCH_INDEX) return BATCH_INDEX;
    BATCH_INDEX = Object.create(null);
    TERMS.forEach(function (r) {
      var seen = {};
      batchKeys(r.s).concat(batchKeys(r.t)).forEach(function (k) {
        if (seen[k]) return;
        seen[k] = true;
        (BATCH_INDEX[k] = BATCH_INDEX[k] || []).push(r.id);
        if (k.length > BATCH_MAXLEN) BATCH_MAXLEN = k.length;
      });
    });
    return BATCH_INDEX;
  }
  function batchFind(text, single) {
    var idx = batchIndex();
    var min = single ? 1 : 2;
    var spans = [], keyOrder = [], keyCount = {};
    var i = 0, n = text.length;
    while (i < n) {
      var hit = null;
      for (var L = Math.min(BATCH_MAXLEN, n - i); L >= min; L--) {
        var k = text.substr(i, L);
        if (idx[k]) { hit = k; break; }
      }
      if (hit) {
        spans.push({ start: i, end: i + hit.length, key: hit });
        if (!keyCount[hit]) { keyCount[hit] = 0; keyOrder.push(hit); }
        keyCount[hit] += 1;
        i += hit.length;
      } else i += 1;
    }
    var list = [], times = {};
    keyOrder.forEach(function (k) {
      idx[k].forEach(function (id) {
        if (!times[id]) list.push(TERM_BY_ID[id]);
        times[id] = (times[id] || 0) + keyCount[k];
      });
    });
    return { spans: spans, keys: keyOrder.length, occurrences: spans.length, list: list, times: times, firstId: function (k) { return idx[k][0]; } };
  }
  function runBatch() {
    var text = $("batch-input").value;
    var cut = text.length > BATCH_MAX_CHARS;
    if (cut) text = text.slice(0, BATCH_MAX_CHARS);
    batch.single = $("batch-single").checked;
    batch.result = text.trim() ? batchFind(text, batch.single) : null;
    batch.text = text;
    batch.cut = cut;
    renderResults();
  }
  function renderBatchMarked() {
    var box = $("batch-marked");
    box.innerHTML = "";
    var res = batch.result;
    if (!res || !res.spans.length) { box.classList.add("hidden"); return; }
    var pos = 0, text = batch.text;
    res.spans.forEach(function (sp) {
      if (sp.start > pos) box.appendChild(document.createTextNode(text.slice(pos, sp.start)));
      var m = document.createElement("mark");
      m.textContent = text.slice(sp.start, sp.end);
      m.setAttribute("data-goto", res.firstId(sp.key));
      box.appendChild(m);
      pos = sp.end;
    });
    if (pos < text.length) box.appendChild(document.createTextNode(text.slice(pos)));
    box.classList.remove("hidden");
  }
  function renderBatchResults() {
    var results = $("results"), emptyState = $("empty-state"), countEl = $("result-count");
    results.innerHTML = "";
    $("dif-legend").classList.add("hidden");
    renderBatchMarked();
    var res = batch.result;
    lastShownList = res ? res.list : [];
    $("batch-bar").classList.toggle("hidden", !(res && res.list.length));
    if (!res) {
      countEl.textContent = "";
      emptyState.textContent = t("batchHint");
      emptyState.classList.remove("hidden");
      return;
    }
    countEl.textContent = (batch.cut ? t("batchCut")(BATCH_MAX_CHARS) : "") + t("batchCount")(res.keys, res.occurrences, res.list.length) + (batch.single ? "" : t("batchNoSingle"));
    if (!res.list.length) {
      emptyState.textContent = t("batchNone");
      emptyState.classList.remove("hidden");
      return;
    }
    emptyState.classList.add("hidden");
    $("dif-legend").classList.toggle("hidden", !state.diffHl);
    var favOn = favSet();
    var limit = showLimit(["b", batch.text, batch.single].join("|"), res.list.length);
    results.innerHTML = res.list.slice(0, limit).map(function (r) {
      return termCardHtml(r, { fav: !!favOn[r.id], times: res.times[r.id] });
    }).join("") + moreButtonHtml(res.list.length, limit);
  }
  function setBatchMode(on) {
    batch.on = !!on;
    if (batch.on) state.favView = false;
    $("btn-batch").setAttribute("aria-pressed", batch.on ? "true" : "false");
    $("batch-box").classList.toggle("hidden", !batch.on);
    document.querySelector(".search-row").classList.toggle("hidden", batch.on);
    document.querySelector(".example-row").classList.toggle("hidden", batch.on);
    if (!batch.on) { $("batch-marked").classList.add("hidden"); $("batch-bar").classList.add("hidden"); }
    updateFavButton();
    renderResults();
    if (batch.on) $("batch-input").focus();
  }
  function favAll(list) {
    var favs = loadFavs(), have = {};
    favs.forEach(function (f) { have[f.id] = true; });
    var now = Date.now(), added = 0;
    list.slice().reverse().forEach(function (r) {
      if (!have[r.id]) { favs.unshift({ id: r.id, at: now }); have[r.id] = true; added += 1; }
    });
    try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch (e) { showToast(t("copyFail")); return; }
    showToast(t("favAllDone")(added, list.length - added));
    markFavCards();
    updateFavButton();
    renderContextBar();
  }

  function markSelectedCard() {
    Array.prototype.forEach.call(document.querySelectorAll("#results .term-card"), function (c) {
      c.classList.toggle("is-selected", !!(chat.term && c.getAttribute("data-id") === chat.term.id));
    });
  }

  /* ---------- 查询历史：只存在本浏览器 localStorage，不上传 ---------- */
  var HISTORY_KEY = "qh_history_v1";
  var HISTORY_MAX = 300;
  function loadHistory() {
    try {
      var list = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      return Array.isArray(list) ? list.filter(function (e) { return e && e.id && Array.isArray(e.msgs); }) : [];
    } catch (e) { return []; }
  }
  function storeHistory(list) {
    list.sort(function (a, b) { return b.updated - a.updated; });
    list = list.slice(0, HISTORY_MAX);
    for (var i = 0; i < 4; i++) {
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list)); return; }
      catch (e) { list = list.slice(0, Math.floor(list.length * 0.8)); }   // 存满时丢掉最旧的
    }
  }
  function startSession(term) {
    if (chat.sending) { chat.requestId += 1; setSending(false); }
    chat.openSecs = {};
    chat.activeSent = null;
    chat.messages = [];
    chat.sessionId = null;
    chat.term = term || null;
    chat.ctxCollapsed = false;
  }
  function saveSession() {
    var msgs = chat.messages.filter(function (m) { return m.role === "user" || m.role === "assistant"; })
      .map(function (m) { return { r: m.role, c: m.content }; });
    if (!msgs.some(function (m) { return m.r === "user"; })) return;
    var now = Date.now();
    if (!chat.sessionId) { chat.sessionId = "s" + now.toString(36) + Math.random().toString(36).slice(2, 7); chat.sessionCreated = now; }
    var list = loadHistory();
    var old = list.filter(function (e) { return e.id === chat.sessionId; })[0];
    list = list.filter(function (e) { return e.id !== chat.sessionId; });
    var term = chat.term;
    list.push({
      id: chat.sessionId,
      created: old ? old.created : chat.sessionCreated || now,
      updated: now,
      termId: term ? term.id : (old ? old.termId : ""),
      s: term ? term.s : (old ? old.s : ""),
      tr: term ? term.t : (old ? old.tr : ""),
      p: term ? term.p : (old ? old.p : ""),
      cn: term ? term.cn : (old ? old.cn : ""),
      msgs: msgs,
    });
    storeHistory(list);
  }
  function appendToSession(id, role, content) {
    var list = loadHistory();
    var e = list.filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    e.msgs.push({ r: role, c: content });
    e.updated = Date.now();
    storeHistory(list);
    if (!$("history-panel").classList.contains("hidden")) renderHistory();
  }
  function openHistoryEntry(id) {
    var e = loadHistory().filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    startSession(TERMS.filter(function (x) { return x.id === e.termId; })[0] || null);
    chat.sessionId = e.id;
    chat.sessionCreated = e.created;
    chat.messages = e.msgs.map(function (m) { return { role: m.r, content: m.c, term: null }; });
    closeHistoryPanel();
    markSelectedCard();
    renderContextBar();
    renderMessages();
    setStatus("");
    setView("chat");
  }
  function deleteHistoryEntry(id) {
    storeHistory(loadHistory().filter(function (x) { return x.id !== id; }));
    if (id === chat.sessionId) chat.sessionId = null;   // 继续提问时会重新存成一条新记录
    renderHistory();
  }
  function clearHistory() {
    if (!window.confirm(t("clearHistoryConfirm"))) return;
    localStorage.removeItem(HISTORY_KEY);
    chat.sessionId = null;
    renderHistory();
  }

  function dayStart(ms) { var d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function dateBucket(ms) {
    var days = Math.round((dayStart(Date.now()) - dayStart(ms)) / 86400000);
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 7) return "last7";
    if (days < 30) return "last30";
    return "earlier";
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function historyTime(ms) {
    var d = new Date(ms);
    var hm = pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    var b = dateBucket(ms);
    if (b === "today") return t("today") + " " + hm;
    if (b === "yesterday") return t("yesterday") + " " + hm;
    return t("monthDay")(d.getMonth() + 1, d.getDate()) + " " + hm;
  }
  function historyMatches(e, q) {
    if (!q) return true;
    var hay = [e.s, e.tr, e.p, e.cn].join(" ").toLowerCase();
    if (hay.indexOf(q) !== -1) return true;
    return e.msgs.some(function (m) { return String(m.c).toLowerCase().indexOf(q) !== -1; });
  }
  function renderHistory() {
    var box = $("history-list");
    box.innerHTML = "";
    Array.prototype.forEach.call(document.querySelectorAll("[data-hgroup]"), function (b) {
      var on = b.getAttribute("data-hgroup") === historyUI.group;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    var all = loadHistory();
    var q = historyUI.query.trim().toLowerCase();
    var list = all.filter(function (e) { return historyMatches(e, q); });
    if (!list.length) {
      var empty = document.createElement("p");
      empty.className = "history-empty";
      empty.textContent = all.length ? t("historyNone") : t("historyEmpty");
      box.appendChild(empty);
      return;
    }
    var groups = [], byKey = {};
    function add(key, label, e) {
      if (!byKey[key]) { byKey[key] = { label: label, items: [] }; groups.push(byKey[key]); }
      byKey[key].items.push(e);
    }
    if (historyUI.group === "date") {
      ["today", "yesterday", "last7", "last30", "earlier"].forEach(function (k) { byKey[k] = { label: t(k), items: [] }; groups.push(byKey[k]); });
      list.forEach(function (e) { byKey[dateBucket(e.updated)].items.push(e); });
    } else if (historyUI.group === "category") {
      list.forEach(function (e) { add("c:" + (e.cn || ""), e.cn || t("noTermGroup"), e); });
    } else {
      list.forEach(function (e) { add("t:" + (e.termId || ""), e.s || t("noTermGroup"), e); });
    }
    groups.forEach(function (g) {
      if (!g.items.length) return;
      var sec = document.createElement("div");
      sec.className = "hgroup";
      var h = document.createElement("div");
      h.className = "hgroup-title";
      h.textContent = g.label;
      var n = document.createElement("span");
      n.className = "hgroup-count";
      n.textContent = String(g.items.length);
      h.appendChild(n);
      sec.appendChild(h);
      g.items.forEach(function (e) {
        var row = document.createElement("div");
        row.className = "hitem" + (e.id === chat.sessionId ? " current" : "");
        var main = document.createElement("button");
        main.type = "button";
        main.className = "hitem-main";
        main.setAttribute("data-open", e.id);
        var top = document.createElement("span");
        top.className = "hitem-term";
        top.textContent = e.s || t("noTermGroup");
        if (e.cn && historyUI.group !== "category") {
          var cat = document.createElement("small");
          cat.textContent = e.cn;
          top.appendChild(cat);
        }
        main.appendChild(top);
        var firstQ = e.msgs.filter(function (m) { return m.r === "user"; })[0];
        var qEl = document.createElement("span");
        qEl.className = "hitem-q";
        qEl.textContent = firstQ ? firstQ.c : "";
        main.appendChild(qEl);
        var meta = document.createElement("span");
        meta.className = "hitem-meta";
        meta.textContent = historyTime(e.updated) + " · " + t("nQuestions")(e.msgs.filter(function (m) { return m.r === "user"; }).length);
        main.appendChild(meta);
        row.appendChild(main);
        var del = document.createElement("button");
        del.type = "button";
        del.className = "hitem-del";
        del.setAttribute("data-del", e.id);
        del.setAttribute("aria-label", t("deleteItem"));
        del.title = t("deleteItem");
        del.textContent = "×";
        var ex = document.createElement("button");
        ex.type = "button";
        ex.className = "hitem-del hitem-export";
        ex.setAttribute("data-export", e.id);
        ex.setAttribute("aria-label", t("convExport"));
        ex.title = t("convExport");
        ex.textContent = "⤓";
        row.appendChild(ex);
        row.appendChild(del);
        sec.appendChild(row);
      });
      box.appendChild(sec);
    });
  }
  function openHistoryPanel() {
    $("history-panel").classList.remove("hidden");
    $("btn-history").setAttribute("aria-expanded", "true");
    renderHistory();
    $("history-search").focus();
  }
  function closeHistoryPanel() {
    var panel = $("history-panel");
    if (panel.classList.contains("hidden")) return;
    var inside = panel.contains(document.activeElement);
    panel.classList.add("hidden");
    $("btn-history").setAttribute("aria-expanded", "false");
    if (inside) $("btn-history").focus();
  }

  /* ---------- 聊天：消息构造 ---------- */
  function pushMessage(role, content, term) {
    chat.messages.push({ role: role, content: content, term: term || null });
  }

  function historyForRequest() {
    // 只把用户与模型的自然语言往返计入历史；提示/错误/来源记录不计入
    var hist = chat.messages.filter(function (m) {
      return m.role === "user" || m.role === "assistant";
    }).map(function (m) { return { role: m.role, content: m.content }; });
    // 末尾待发送的用户消息在请求体里另行追加，此处去掉以避免重复
    if (hist.length && hist[hist.length - 1].role === "user") hist = hist.slice(0, -1);
    return hist;
  }

  /* 译名情况：由程序判断（不靠模型猜），模型据此选用 A1（有差别）或 A2（只有一种写法） */
  function renderingStatus(r) {
    var names = [["WHO", r.who], ["PMPH", r.pmph], ["WFCMS", r.wfcms]];
    var have = names.filter(function (x) { return x[1]; });
    var empty = names.filter(function (x) { return !x[1]; }).map(function (x) { return x[0]; });
    if (!have.length) return t("stNone");
    if (have.length === 1) return t("stOnly")(have[0][0]);
    var groups = [], seen = {};
    have.forEach(function (x) {
      if (!seen[x[1]]) { seen[x[1]] = []; groups.push(seen[x[1]]); }
      seen[x[1]].push(x[0]);
    });
    if (groups.length === 1) return t("stSame")(groups[0], empty);
    return t("stDiff")(groups.length, groups.map(function (g) {
      return g.length > 1 ? t("stGroupSame")(g) : t("stGroupOne")(g[0]);
    }), empty);
  }

  function termContextBlock(r) {
    var lines = [t("ctxHeader")];
    lines.push(t("ctxSimple") + r.s);
    lines.push(t("ctxTrad") + r.t);
    lines.push(t("ctxPinyin") + (r.p || "—"));
    lines.push(t("ctxCategory") + r.cn + (r.cc ? " / " + r.cc : ""));
    lines.push("WHO: " + (r.who || "—"));
    lines.push("PMPH(" + t("pmphDraft") + "): " + (r.pmph || "—"));
    lines.push("WFCMS: " + (r.wfcms || "—"));
    lines.push(t("ctxStatus") + renderingStatus(r));
    lines.push(r.ei ? t("ctxInterp") + r.ei : t("ctxNoInterp"));
    lines.push(t("ctxFooter"));
    return lines.join("\n");
  }

  /* ---------- 复制与提示 ---------- */
  var toastTimer = null;
  function showToast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add("hidden"); }, 1800);
  }
  function copyText(text, okMsg) {
    function done() { showToast(okMsg || (t("copied") + (text.length > 40 ? "" : "：" + text))); }
    function fallback() {
      try {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand && document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) done(); else showToast(t("copyFail"));
      } catch (e) { showToast(t("copyFail")); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
  }

  /* ---------- 聊天：渲染（全部使用 textContent，模型文本不拼入 HTML） ---------- */
  var BRUSH_SVG_NS = "http://www.w3.org/2000/svg";
  function brushIcon() {
    var svg = document.createElementNS(BRUSH_SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "brush");
    svg.setAttribute("aria-hidden", "true");
    ["M15 3l6 6-9 9-4 1 1-4z", "M13 5l6 6", "M5 21l2-2"].forEach(function (d) {
      var p = document.createElementNS(BRUSH_SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    });
    return svg;
  }

  /* ---------- 音标：按词查 ipa.js（离线表）；切词规则与 tools/build_ipa.py 一致 ---------- */
  var IPA_STOP = {};
  "a an and the of to in on at by for or with from as into is are be not its it this that than which".split(" ").forEach(function (w) { IPA_STOP[w] = true; });
  function ipaWords(text) {
    var out = [], seen = {};
    (String(text).match(/[A-Za-z][A-Za-z']*/g) || []).forEach(function (tok) {
      tok = tok.replace(/^'+|'+$/g, "");
      if (!tok) return;
      if (tok.length <= 4 && tok === tok.toUpperCase()) return;   // BL、GB、TCM 等缩写
      var w = tok.toLowerCase();
      if (/'s$/.test(w)) w = w.slice(0, -2);
      if (IPA_STOP[w] || w.length < 2 || seen[w]) return;
      seen[w] = true;
      out.push(w);
    });
    return out;
  }
  function ipaLineNode(text) {
    var line = document.createElement("div");
    line.className = "ipa-line";
    if (typeof IPA === "undefined") { line.textContent = t("ipaNoData"); return line; }
    var words = ipaWords(text);
    if (!words.length) { line.textContent = t("ipaNone"); return line; }
    words.forEach(function (w) {
      var item = document.createElement("span");
      item.className = "ipa-item";
      var word = document.createElement("span");
      word.className = "ipa-word";
      word.textContent = w;
      item.appendChild(word);
      var p = Object.prototype.hasOwnProperty.call(IPA, w) ? IPA[w] : null;
      if (!p) {
        var miss = document.createElement("span");
        miss.className = "ipa-miss";
        miss.textContent = t("ipaMissing");
        item.appendChild(miss);
      } else {
        if (p.indexOf("英 ") === 0) {
          var uk = document.createElement("span");
          uk.className = "ipa-uk";
          uk.textContent = t("ipaUK");
          item.appendChild(uk);
          p = p.slice(2);
        }
        var sym = document.createElement("span");
        sym.className = "ipa-sym";
        sym.textContent = "/" + p + "/";
        item.appendChild(sym);
      }
      line.appendChild(item);
    });
    return line;
  }
  function toggleIpa(btn) {
    var row = btn.closest(".src-row");
    if (!row) return;
    var next = row.nextElementSibling;
    if (next && next.classList.contains("ipa-line")) {
      next.parentNode.removeChild(next);
      btn.setAttribute("aria-expanded", "false");
      return;
    }
    row.parentNode.insertBefore(ipaLineNode(btn.getAttribute("data-ipa")), row.nextSibling);
    btn.setAttribute("aria-expanded", "true");
  }

  function sourceListNode(r) {
    var dm = state.diffHl ? diffMarks(r) : null;
    var list = document.createElement("div");
    list.className = "src-list";
    SOURCES.forEach(function (s) {
      var row = document.createElement("div");
      row.className = "src-row ctx-line";
      var tag = document.createElement("span");
      tag.className = "src-tag";
      var dot = document.createElement("i");
      dot.className = s.dot;
      tag.appendChild(dot);
      tag.appendChild(document.createTextNode(t(s.key)));
      if (s.draft) {
        var d = document.createElement("span");
        d.className = "draft";
        d.textContent = " " + t("pmphDraft");
        tag.appendChild(d);
      }
      row.appendChild(tag);
      var val = document.createElement("span");
      var v = r[s.key];
      if (v) {
        val.className = "src-en";
        if (dm) diffFill(val, dm[s.key]); else val.textContent = v;
        row.appendChild(val);
        var acts = document.createElement("span");
        acts.className = "row-acts";
        var ib = document.createElement("button");
        ib.type = "button";
        ib.className = "copy-btn ipa-btn";
        ib.setAttribute("aria-expanded", "false");
        ib.setAttribute("data-ipa", v);
        ib.textContent = t("ipa");
        acts.appendChild(ib);
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "copy-btn";
        btn.setAttribute("data-copy", v);
        btn.textContent = t("copy");
        acts.appendChild(btn);
        row.appendChild(acts);
      } else {
        val.className = "src-missing";
        val.textContent = "— " + t("missing");
        row.appendChild(val);
        row.appendChild(document.createElement("span"));
      }
      list.appendChild(row);
    });
    if (dm && !dm.any) {
      var dn = document.createElement("div");
      dn.className = "dif-note";
      dn.textContent = t("difSpaceOnly");
      list.appendChild(dn);
    }
    var acu = acuNoteNode(r);
    if (acu) list.appendChild(acu);
    return list;
  }

  function roleLabel(role) {
    if (role === "user") return t("roleUser");
    if (role === "assistant") return t("roleAssistant");
    if (role === "notice") return t("roleNotice");
    if (role === "error") return t("roleError");
    return "";
  }

  /* 模型文本的安全渲染：不使用 innerHTML。
   * 先剥离 Markdown 记号（#、表格语法、列表符号、行内代码），再把 **…** 用 DOM 渲染为 <strong>、【…】小标题渲染为朱红加粗；
   * 所有文本均以文本节点写入，模型输出中的 HTML 不会被解析执行。 */
  function stripMarkdown(text) {
    return String(text)
      .replace(/^\s{0,3}#{1,6}\s+/gm, "")                     // 标题记号
      .replace(/^\s{0,3}>\s?/gm, "")                          // 引用记号
      .replace(/^\s*\|?[\s:|-]*-{3,}[\s:|-]*\|?\s*$/gm, "")   // 表格分隔行
      .replace(/\|/g, " ")                                    // 表格竖线
      .replace(/`{1,3}/g, "")                                 // 代码记号
      .replace(/^\s*[-*+]\s+/gm, "")                          // 无序列表记号
      .replace(/_{2}(.+?)_{2}/g, "**$1**")                    // __粗体__ 归一化
      .replace(/(^|[^*])\*(?!\*)/g, "$1");                    // 残留的单星号强调记号
  }

  function appendHeadings(parent, text) {
    text.split(/(【[^】\n]{1,24}】)/g).forEach(function (seg, i) {
      if (!seg) return;
      if (i % 2 === 1) {
        var h = document.createElement("span");
        h.className = "msg-h";
        h.textContent = seg;
        parent.appendChild(h);
      } else {
        parent.appendChild(document.createTextNode(seg));
      }
    });
  }

  function appendRichText(parent, text) {
    var parts = stripMarkdown(text).split(/\*\*(.+?)\*\*/g); // 交替：普通文本 / 加粗文本
    parts.forEach(function (part, i) {
      if (!part) return;
      if (i % 2 === 1) {
        var strong = document.createElement("strong");
        strong.textContent = part;
        parent.appendChild(strong);
      } else {
        appendHeadings(parent, part);
      }
    });
  }

  /* 专注阅读：把回答按【】小节分块；默认只展开【结论】（没有结论时展开第一节），其余点开再看。
   * 使用者展开过的小节记在 chat.openSecs 里，重新渲染时保持展开。 */
  function appendSections(parent, text, index) {
    var src = String(text).replace(/\*\*(【[^】\n]{1,24}】)\*\*/g, "$1");
    var parts = src.split(/(【[^】\n]{1,24}】)/g);
    if (parts.length < 5) return false;   // 少于两个小节：不分块
    var pre = parts[0].trim();
    if (pre) { var p = document.createElement("div"); p.className = "msg-pre alt-host"; appendRichText(p, pre); parent.appendChild(p); }
    var heads = [];
    for (var i = 1; i < parts.length; i += 2) heads.push(parts[i]);
    var main = heads.indexOf("【结论】") !== -1 ? "【结论】" : (heads.indexOf("【回答】") !== -1 ? "【回答】" : heads[0]);
    var opened = (chat.openSecs && chat.openSecs[index]) || {};
    for (var j = 1; j < parts.length; j += 2) {
      var d = document.createElement("details");
      d.className = "msg-sec";
      d.setAttribute("data-sec", parts[j]);
      d.setAttribute("data-msg", String(index));
      if (parts[j] === main || opened[parts[j]]) d.open = true;
      var sum = document.createElement("summary");
      var h = document.createElement("span");
      h.className = "msg-h";
      h.textContent = parts[j];
      sum.appendChild(h);
      d.appendChild(sum);
      var b = document.createElement("div");
      b.className = "msg-sec-body alt-host";
      appendRichText(b, (parts[j + 1] || "").replace(/^\s+|\s+$/g, ""));
      d.appendChild(b);
      d.addEventListener("toggle", function (ev) {
        var el = ev.currentTarget, mi = el.getAttribute("data-msg");
        chat.openSecs = chat.openSecs || {};
        chat.openSecs[mi] = chat.openSecs[mi] || {};
        chat.openSecs[mi][el.getAttribute("data-sec")] = el.open;
      });
      parent.appendChild(d);
    }
    return true;
  }

  /* 逐句聚焦：把回答切成句子（。！？；与换行为界，【】小标题不算句子），每句一个 span，同一句跨粗体时共用编号。
   * 点一句：只亮这一句，其余变淡；↑↓ 换句；Esc 或再点一次取消。只改显示。 */
  function wrapSentences(root) {
    var idx = 0, open = false;
    var SEG = /[^。！？!?；;\n]+[。！？!?；;]*[”’」』）)〕]*|[。！？!?；;]+[”’」』）)〕]*|\n+/g;
    function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (ch) {
        if (ch.nodeType === 3) {
          var segs = ch.nodeValue.match(SEG) || [];
          var frag = document.createDocumentFragment();
          segs.forEach(function (seg) {
            if (!seg.trim()) { frag.appendChild(document.createTextNode(seg)); if (/\n/.test(seg) && open) { idx += 1; open = false; } return; }
            var sp = document.createElement("span");
            sp.className = "sent";
            sp.setAttribute("data-s", String(idx));
            sp.textContent = seg;
            frag.appendChild(sp);
            open = true;
            if (/[。！？!?；;][”’」』）)〕]*$/.test(seg)) { idx += 1; open = false; }
          });
          node.replaceChild(frag, ch);
        } else if (ch.nodeType === 1) {
          if (ch.classList.contains("msg-h") || ch.tagName === "SUMMARY") { if (open) { idx += 1; open = false; } return; }
          walk(ch);
        }
      });
    }
    walk(root);
  }
  function applyActiveSent() {
    Array.prototype.forEach.call(document.querySelectorAll("#chat-messages .msg.sent-mode"), function (m) {
      m.classList.remove("sent-mode");
      Array.prototype.forEach.call(m.querySelectorAll(".sent.on"), function (x) { x.classList.remove("on"); });
    });
    var a = chat.activeSent;
    if (!a || !sentOn()) return;
    var msg = document.querySelector('#chat-messages .msg[data-mi="' + a.mi + '"]');
    if (!msg) return;
    var spans = msg.querySelectorAll('.sent[data-s="' + a.s + '"]');
    if (!spans.length) return;
    msg.classList.add("sent-mode");
    Array.prototype.forEach.call(spans, function (x) {
      x.classList.add("on");
      var d = x.closest("details");
      if (d && !d.open) d.open = true;
    });
  }
  function moveSent(step) {
    var a = chat.activeSent;
    if (!a) return;
    var msg = document.querySelector('#chat-messages .msg[data-mi="' + a.mi + '"]');
    if (!msg) return;
    var max = 0;
    Array.prototype.forEach.call(msg.querySelectorAll(".sent"), function (x) { max = Math.max(max, Number(x.getAttribute("data-s"))); });
    a.s = Math.max(0, Math.min(max, a.s + step));
    applyActiveSent();
    var on = msg.querySelector(".sent.on");
    if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest" });
  }

  function plainReply(text) { return stripMarkdown(text).replace(/\*\*(.+?)\*\*/g, "$1"); }

  function messageNode(m, index) {
    var div = document.createElement("div");
    div.className = "msg msg-" + m.role;
    if (m.role === "context" && m.term) {
      // 来源记录只在对话区顶部显示一次；这里只留一条分隔线，标明此处切换了词条
      div.textContent = t("ctxSwitched")(m.term.s);
      return div;
    }
    if (m.role === "user") {
      div.textContent = m.content;   // 使用者输入按纯文本显示
      return div;
    }
    if (m.role === "assistant") {
      // 每条模型回复都带「模型生成（需人工核查）」标签；样式为“页边批注”（虚线、毛笔），与来源记录的实线方框区分
      var head = document.createElement("div");
      head.className = "msg-head";
      head.appendChild(brushIcon());
      var name = document.createElement("span");
      name.className = "msg-avatar-name";
      name.textContent = t("brushName");
      head.appendChild(name);
      var alabel = document.createElement("span");
      alabel.className = "msg-role msg-role-assistant";
      alabel.textContent = t("roleAssistant");
      head.appendChild(alabel);
      var copy = document.createElement("button");
      copy.type = "button";
      copy.className = "copy-btn";
      copy.setAttribute("data-copy-msg", String(index));
      copy.textContent = t("copy");
      head.appendChild(copy);
      div.appendChild(head);
      var abody = document.createElement("div");
      abody.className = "msg-body";
      div.setAttribute("data-mi", String(index));
      var chunked = chunkOn() && appendSections(abody, m.content, index);
      if (!chunked) { appendRichText(abody, m.content); abody.classList.add("alt-host"); }
      else if (abody.querySelectorAll("details.msg-sec:not([open])").length) {
        var all = document.createElement("button");
        all.type = "button";
        all.className = "copy-btn msg-expand";
        all.setAttribute("data-expand-msg", String(index));
        all.textContent = t("expandAll");
        head.insertBefore(all, copy);
      }
      if (sentOn()) {
        wrapSentences(abody);
        abody.tabIndex = 0;
        abody.title = t("sentHint");
      }
      div.appendChild(abody);
      return div;
    }
    var label = document.createElement("span");
    label.className = "msg-role";
    label.textContent = roleLabel(m.role);
    div.appendChild(label);
    div.appendChild(document.createTextNode(m.content));
    if (m.role === "error") {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ghost-btn msg-retry";
      btn.setAttribute("data-action", "retry");
      btn.textContent = t("retry");
      div.appendChild(btn);
    }
    return div;
  }

  /* 等待模型回答：戥子（称药小秤）左右摆动 */
  function pendingNode() {
    var wrap = document.createElement("div");
    wrap.className = "pending";
    wrap.id = "chat-pending";
    wrap.innerHTML = '<svg viewBox="0 0 64 38" aria-hidden="true">' +
      '<line x1="32" y1="2" x2="32" y2="12" stroke="currentColor" stroke-width="1.4"/>' +
      '<circle cx="32" cy="2.5" r="2" fill="var(--zhu)"/>' +
      '<g class="beam"><line x1="6" y1="12" x2="58" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
      '<line x1="11" y1="12" x2="7" y2="27" stroke="currentColor" stroke-width="0.9"/><line x1="11" y1="12" x2="15" y2="27" stroke="currentColor" stroke-width="0.9"/>' +
      '<path d="M3 27h16a8 4 0 0 1-16 0z" fill="var(--line)" stroke="currentColor" stroke-width="0.9"/>' +
      '<line x1="53" y1="12" x2="53" y2="25" stroke="currentColor" stroke-width="0.9"/>' +
      '<rect x="49" y="25" width="8" height="7" rx="1.5" fill="var(--zhu)"/></g></svg>';
    var txt = document.createElement("span");
    txt.textContent = chat.term ? t("pendingTerm")(chat.term.s) : t("pendingNone");
    wrap.appendChild(txt);
    return wrap;
  }
  function syncPending() {
    var box = $("chat-messages");
    var old = $("chat-pending");
    if (old) old.parentNode.removeChild(old);
    if (chat.sending) { box.appendChild(pendingNode()); box.scrollTop = box.scrollHeight; }
  }

  function renderMessages(opts) {
    var box = $("chat-messages");
    box.innerHTML = "";
    chat.messages.forEach(function (m, i) { box.appendChild(messageNode(m, i)); });
    applyActiveSent();
    syncPending();
    box.scrollTop = box.scrollHeight;
    // 新回复到达：滚到这条回复的开头，从头往下读，不必再往回翻
    if (opts && opts.toReplyStart) {
      var replies = box.querySelectorAll(".msg-assistant");
      var last = replies[replies.length - 1];
      if (last) box.scrollTop += last.getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
    }
  }

  /* 来源记录（刻本正文）：对话区顶部固定一张词条卡，可收起 */
  function renderContextBar() {
    var bar = $("chat-context");
    bar.innerHTML = "";
    bar.classList.toggle("collapsed", !!chat.ctxCollapsed);
    syncHash();
    if (!chat.term) { bar.classList.add("hidden"); updateTabLabel(); return; }
    var r = chat.term;
    var top = document.createElement("div");
    top.className = "ctx-top";
    var title = document.createElement("span");
    title.className = "ctx-title";
    title.textContent = r.s + (r.t && r.t !== r.s ? " " + r.t : "");
    top.appendChild(title);
    var meta = document.createElement("span");
    meta.className = "ctx-meta";
    meta.textContent = (r.p ? r.p + " · " : "") + r.cn;
    top.appendChild(meta);
    var acts = document.createElement("span");
    acts.className = "ctx-actions";
    var faved = isFav(r.id);
    var fb = document.createElement("button");
    fb.type = "button";
    fb.className = "ghost-btn ctx-fav" + (faved ? " on" : "");
    fb.setAttribute("data-action", "fav");
    fb.setAttribute("aria-pressed", faved ? "true" : "false");
    fb.textContent = faved ? t("faved") : t("fav");
    acts.appendChild(fb);
    var lk = document.createElement("button");
    lk.type = "button";
    lk.className = "ghost-btn";
    lk.setAttribute("data-action", "copy-link");
    lk.textContent = t("copyLink");
    acts.appendChild(lk);
    var tog = document.createElement("button");
    tog.type = "button";
    tog.className = "ghost-btn";
    tog.setAttribute("data-action", "toggle-term");
    tog.setAttribute("aria-expanded", chat.ctxCollapsed ? "false" : "true");
    tog.textContent = chat.ctxCollapsed ? t("expand") : t("collapse");
    acts.appendChild(tog);
    var clear = document.createElement("button");
    clear.type = "button";
    clear.className = "ghost-btn ctx-clear";
    clear.setAttribute("data-action", "clear-term");
    clear.textContent = t("ctxClear");
    acts.appendChild(clear);
    top.appendChild(acts);
    bar.appendChild(top);

    var label = document.createElement("div");
    label.className = "ctx-label";
    label.textContent = t("ctxLabel");
    bar.appendChild(label);
    bar.appendChild(sourceListNode(r));

    var summary = document.createElement("div");
    summary.className = "ctx-summary";
    summary.textContent = [r.who, r.pmph, r.wfcms].map(function (v) { return v || "—"; }).join("  ·  ");
    bar.appendChild(summary);

    if (r.ei) {
      var det = document.createElement("details");
      det.className = "ctx-interp";
      var sum = document.createElement("summary");
      sum.textContent = t("interp");
      det.appendChild(sum);
      var eiText = document.createElement("div");
      eiText.className = "ei-text alt-host";
      eiText.textContent = r.ei;
      det.appendChild(eiText);
      bar.appendChild(det);
    }
    bar.classList.remove("hidden");
    updateTabLabel();
  }

  /* ---------- 窄屏：检索 / 对话 切换 ---------- */
  function setView(v) {
    $("layout").setAttribute("data-view", v);
    Array.prototype.forEach.call(document.querySelectorAll("[data-view-btn]"), function (b) {
      var on = b.getAttribute("data-view-btn") === v;
      b.classList.toggle("active", on);
      b.setAttribute("aria-current", on ? "page" : "false");
    });
  }
  function updateTabLabel() {
    var el = $("tab-chat-label");
    if (el) el.textContent = t("tabChat") + (chat.term ? "（" + chat.term.s + "）" : "");
  }

  /* ---------- 聊天：选择词条 / 清空 ---------- */
  function selectTerm(id, noFocus) {
    var r = TERMS.filter(function (x) { return x.id === id; })[0];
    if (!r) return;
    if (chat.term && chat.term.id === r.id) {
      // 点的就是当前词条：不打断正在进行的对话
      markSelectedCard();
      setView("chat");
      if (!noFocus) $("chat-input").focus();
      return;
    }
    // 换了词条：上一段对话已自动存入历史，这里开一段新对话
    startSession(r);
    markSelectedCard();
    renderContextBar();
    renderMessages();
    setStatus("");
    setView("chat");
    if (!noFocus) $("chat-input").focus();   // 从链接打开时不弹出手机键盘
  }

  function clearTerm() {
    chat.term = null;
    markSelectedCard();
    renderContextBar();
  }

  function clearChat(noFocus) {
    chat.requestId += 1;
    chat.openSecs = {};
    chat.activeSent = null;
    chat.messages = [];
    chat.term = null;
    chat.sessionId = null;
    chat.sending = false;
    setStatus("");
    markSelectedCard();
    renderContextBar();
    renderMessages();
    $("chat-input").value = "";
    $("btn-send").disabled = false;
    $("btn-send").textContent = t("send");
    if (noFocus !== true) $("chat-input").focus();
  }

  /* 回到首页：清空检索与当前词条、退出词表、关掉面板（进行中的对话已自动存入历史） */
  function goHome() {
    closeSettings(); closeHelp(); closeHistoryPanel();
    clearChat(true);
    state.query = ""; state.category = ""; state.favView = false; state.statFilter = "";
    closeStats();
    $("batch-input").value = ""; batch.result = null;
    if (batch.on) setBatchMode(false);
    $("search-input").value = "";
    $("category-select").value = "";
    updateFavButton();
    renderResults();
    setView("search");
    var sp = document.querySelector(".search-panel");
    if (sp) sp.scrollTop = 0;
    if (!localStorage.getItem("qh_intro_seen")) openIntro();
    else if (!(window.matchMedia && window.matchMedia("(max-width: 860px)").matches)) $("search-input").focus();
  }

  function setStatus(msg) { $("chat-status").textContent = msg; }

  function setSending(on) {
    chat.sending = on;
    var btn = $("btn-send");
    btn.disabled = on;
    btn.textContent = on ? t("sendingBtn") : t("send");
    setStatus(on ? t("sending") : "");
    syncPending();
  }

  /* ---------- 节气（按太阳视黄经计算，不联网） ---------- */
  var TERM_NAMES = {
    zh: ["春分", "清明", "谷雨", "立夏", "小满", "芒种", "夏至", "小暑", "大暑", "立秋", "处暑", "白露",
      "秋分", "寒露", "霜降", "立冬", "小雪", "大雪", "冬至", "小寒", "大寒", "立春", "雨水", "惊蛰"],
    en: ["Spring Equinox", "Clear and Bright", "Grain Rain", "Start of Summer", "Grain Buds", "Grain in Ear",
      "Summer Solstice", "Minor Heat", "Major Heat", "Start of Autumn", "End of Heat", "White Dew",
      "Autumn Equinox", "Cold Dew", "Frost's Descent", "Start of Winter", "Minor Snow", "Major Snow",
      "Winter Solstice", "Minor Cold", "Major Cold", "Start of Spring", "Rain Water", "Awakening of Insects"]
  };
  function sunLongitude(ms) {
    var d2r = Math.PI / 180;
    var T = (ms / 86400000 + 2440587.5 - 2451545) / 36525;
    var L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
    var M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * d2r;
    var C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M) +
      (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
    var om = (125.04 - 1934.136 * T) * d2r;
    var lon = L0 + C - 0.00569 - 0.00478 * Math.sin(om);
    return ((lon % 360) + 360) % 360;
  }
  // 以北京时间计日：某日的“日终”为该日 24:00（UTC 16:00）
  function solarTermInfo(now) {
    var bj = new Date(now.getTime() + 8 * 3600000);
    var y = bj.getUTCFullYear(), mo = bj.getUTCMonth(), d = bj.getUTCDate();
    function dayEnd(off) { return Date.UTC(y, mo, d + off, 16, 0, 0); }
    function idx(ms) { return Math.floor(sunLongitude(ms) / 15); }
    var cur = idx(dayEnd(0));
    var todayIs = idx(dayEnd(-1)) !== cur;
    var off = 1;
    while (idx(dayEnd(off)) === cur && off < 20) off++;
    var nd = new Date(dayEnd(off));
    return { cur: cur, todayIs: todayIs, next: (cur + 1) % 24, nextMonth: nd.getUTCMonth() + 1, nextDay: nd.getUTCDate() };
  }
  function renderSolarTerm() {
    var el = $("solar-term");
    if (!el) return;
    el.innerHTML = "";
    try {
      var info = solarTermInfo(new Date());
      var names = TERM_NAMES[state.lang];
      var b = document.createElement("b");
      b.textContent = names[info.cur];
      el.appendChild(document.createTextNode(info.todayIs ? t("solarToday") : t("solarNow")));
      el.appendChild(b);
      var next = document.createElement("span");
      next.className = "next";
      next.textContent = t("solarNext")(names[info.next], info.nextMonth, info.nextDay);
      el.appendChild(next);
    } catch (e) { /* 节气只是装饰，出错时不显示 */ }
  }

  /* ---------- 聊天：网络请求 ---------- */
  /* 默认服务商：深度求索 DeepSeek 官方 OpenAI 兼容接口（2026-12-06 核对官方文档：base_url https://api.deepseek.com，模型 deepseek-flash） */
  var DEEPSEEK = { endpoint: "https://api.deepseek.com", model: "deepseek-flash" };
  function isDeepseekUrl(u) { return /^https:\/\/api\.deepseek\.com\/?(v1\/?)?$/.test(String(u || "").trim()); }
  function getAIConfig() {
    var endpoint = localStorage.getItem("qh_ai_endpoint") || "";
    var model = localStorage.getItem("qh_ai_model") || "";
    // 未选过服务商：没填过地址或填的就是 DeepSeek 时按 DeepSeek；以前填过别的地址的保持原样
    var provider = localStorage.getItem("qh_ai_provider") || (!endpoint || isDeepseekUrl(endpoint) ? "deepseek" : "custom");
    if (provider === "deepseek") {
      endpoint = endpoint || DEEPSEEK.endpoint;
      model = model || DEEPSEEK.model;
    }
    return { provider: provider, endpoint: endpoint, model: model, key: localStorage.getItem("qh_ai_key") || "" };
  }
  function hasAIConfig() { var c = getAIConfig(); return !!(c.endpoint && c.key); }

  function fetchImpl() {
    if (typeof window !== "undefined" && typeof window.fetch === "function") return window.fetch.bind(window);
    if (typeof fetch === "function") return fetch;
    return null;
  }

  function buildPayload(userText) {
    var cfg = getAIConfig();
    var msgs = [{ role: "system", content: t("sysPrompt") }];
    // 词条上下文作为独立的 system 消息发送，不使用 assistant 角色，避免与模型生成内容混淆
    if (chat.term) msgs.push({ role: "system", content: termContextBlock(chat.term) });
    historyForRequest().forEach(function (m) { msgs.push(m); });
    msgs.push({ role: "user", content: userText });
    var payload = { model: cfg.model || "gpt-4o-mini", temperature: 0.2, messages: msgs };
    // DeepSeek 默认开启思考模式，思考模式不支持 temperature；这里关掉思考，保持低温度、回复更快
    if (isDeepseekUrl(cfg.endpoint)) payload.thinking = { type: "disabled" };
    return payload;
  }

  function performRequest(userText) {
    var cfg = getAIConfig();
    var doFetch = fetchImpl();
    if (!doFetch) {
      pushMessage("error", t("noFetch"));
      renderMessages();
      setSending(false);
      return;
    }
    setSending(true);
    var requestId = ++chat.requestId;
    var sid = chat.sessionId;
    var url = cfg.endpoint.replace(/\/+$/, "") + "/chat/completions";
    var payload = buildPayload(userText);

    doFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + cfg.key },
      body: JSON.stringify(payload),
    })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        var text = data && data.choices && data.choices[0] && data.choices[0].message
          ? data.choices[0].message.content : JSON.stringify(data);
        if (requestId !== chat.requestId) {
          // 等待期间已换词条或另起一页：回复不进当前对话，补存到原来那段对话的历史里
          if (sid && sid !== chat.sessionId) appendToSession(sid, "assistant", text);
          return;
        }
        pushMessage("assistant", text);
        saveSession();
        setSending(false);
        renderMessages({ toReplyStart: true });
      })
      .catch(function (err) {
        if (requestId !== chat.requestId) return;
        pushMessage("error", navigator.onLine === false ? t("offlineChat") : t("errorPrefix") + (err && err.message ? err.message : String(err)));
        setSending(false);
        renderMessages();
      });
  }

  function submitFromInput() {
    if (chat.sending) return;
    var input = $("chat-input");
    var text = input.value.trim();
    if (!text) return;
    if (!hasAIConfig()) {
      // 未填密钥：不发任何网络请求、不制造假回复；直接打开设置，问题留在输入框里
      setStatus(t("needKey"));
      openSettings(true);
      return;
    }
    pushMessage("user", text);
    saveSession();
    input.value = "";
    // 窄屏：发出第一问后自动收起词条卡，给对话留出空间（可再展开）
    if (chat.term && !chat.ctxCollapsed && window.matchMedia && window.matchMedia("(max-width: 860px)").matches) {
      chat.ctxCollapsed = true;
      renderContextBar();
    }
    renderMessages();
    performRequest(text);
  }

  function retryLast() {
    if (chat.sending) return;
    var lastUser = null;
    for (var i = chat.messages.length - 1; i >= 0; i--) {
      if (chat.messages[i].role === "user") { lastUser = chat.messages[i]; break; }
    }
    if (!lastUser) return;
    if (!hasAIConfig()) { setStatus(t("needKey")); openSettings(true); return; }
    performRequest(lastUser.content);
  }

  /* ---------- 类别下拉 ---------- */
  function fillCategories() {
    var seen = {};
    var sel = $("category-select");
    var first = sel.options[0];
    sel.innerHTML = "";
    sel.appendChild(first);
    TERMS.forEach(function (r) {
      if (!seen[r.cn]) {
        seen[r.cn] = true;
        var opt = document.createElement("option");
        opt.value = r.cn;
        opt.textContent = r.cn;
        sel.appendChild(opt);
      }
    });
  }

  /* ---------- i18n / 主题 ---------- */
  function applyI18n() {
    document.documentElement.lang = state.lang === "zh" ? "zh-CN" : "en";
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      var key = el.getAttribute("data-i18n");
      if (I18N[state.lang][key]) el.textContent = I18N[state.lang][key];
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach(function (el) {
      var key = el.getAttribute("data-i18n-placeholder");
      if (I18N[state.lang][key]) el.setAttribute("placeholder", I18N[state.lang][key]);
    });
    document.querySelectorAll("[data-i18n-title]").forEach(function (el) {
      var key = el.getAttribute("data-i18n-title");
      if (I18N[state.lang][key]) el.setAttribute("title", I18N[state.lang][key]);
    });
    document.querySelectorAll("[data-i18n-aria]").forEach(function (el) {
      var key = el.getAttribute("data-i18n-aria");
      if (I18N[state.lang][key]) el.setAttribute("aria-label", I18N[state.lang][key]);
    });
    document.querySelectorAll("[data-quick]").forEach(function (el) {
      el.textContent = t(el.getAttribute("data-quick"));
    });
    syncInputPlaceholder();
    var catAll = $("cat-all");
    if (catAll) catAll.textContent = t("allCategories");
    $("btn-lang").textContent = state.lang === "zh" ? "EN" : "中";
    if (!chat.sending) $("btn-send").textContent = t("send");
    renderSolarTerm();
    if (!$("history-panel").classList.contains("hidden")) renderHistory();
    if (!$("intro-modal").classList.contains("hidden")) renderIntro();
    if (!$("help-modal").classList.contains("hidden")) renderHelp();
    if (!$("stats-modal").classList.contains("hidden")) renderStats();
    renderResults();
    renderContextBar();
    renderMessages();
  }

  // 手机窄屏：输入框提示只留「输入问题」，免得折行被截断（手机也用不到 Shift+Enter）
  var narrowMq = window.matchMedia ? window.matchMedia("(max-width: 640px)") : null;
  function syncInputPlaceholder() {
    $("chat-input").setAttribute("placeholder", t(narrowMq && narrowMq.matches ? "chatPlaceholderShort" : "chatPlaceholder"));
  }
  if (narrowMq) {
    if (narrowMq.addEventListener) narrowMq.addEventListener("change", syncInputPlaceholder);
    else if (narrowMq.addListener) narrowMq.addListener(syncInputPlaceholder);
  }

  function applyFocus() {
    var root = document.documentElement;
    root.classList.toggle("focus-mode", state.focusOpts.noise);
    root.classList.toggle("focus-big", state.focusOpts.big);
    root.classList.toggle("focus-lines", state.focusOpts.lines);
    var on = anyReading();
    $("btn-focus").setAttribute("aria-pressed", on ? "true" : "false");
    $("btn-focus").classList.toggle("on", on);
    FOCUS_KEYS.forEach(function (k) { $("set-focus-" + k).checked = state.focusOpts[k]; });
    if (!sentOn()) chat.activeSent = null;
    renderResults();
    renderMessages();
    renderContextBar();
  }
  function saveReading() { localStorage.setItem("qh_reading_v2", JSON.stringify(state.focusOpts)); }
  // 靶心按钮：有任何一项开着 → 全部暂停（记住当前组合）；全关时 → 恢复上次的组合（从没设过则用常用组合）
  function toggleReading() {
    if (anyReading()) {
      localStorage.setItem("qh_reading_saved", JSON.stringify(state.focusOpts));
      FOCUS_KEYS.forEach(function (k) { state.focusOpts[k] = false; });
      saveReading(); applyFocus();
      showToast(t("focusOffToast"));
      return;
    }
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem("qh_reading_saved") || "null"); } catch (e) {}
    var useSaved = saved && FOCUS_KEYS.some(function (k) { return saved[k] === true; });
    FOCUS_KEYS.forEach(function (k) { state.focusOpts[k] = useSaved ? saved[k] === true : (k === "noise" || k === "big" || k === "page" || k === "chunk"); });
    saveReading(); applyFocus();
    showToast(t("focusOnToast"));
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    $("btn-theme").setAttribute("title", state.theme === "dark" ? t("themeLight") : t("themeDark"));
  }

  /* ---------- 弹窗的键盘与读屏支持（WCAG 2.4.3）----------
   * 打开：记住打开前的焦点，把焦点移进弹窗；弹窗背后的页面设为 inert（不能点、不能 Tab 到、读屏不读）。
   * 关闭：解除 inert；若焦点还在弹窗里或已丢失，就送回打开它的按钮。 */
  var MODAL_IDS = ["intro-modal", "help-modal", "settings-modal", "stats-modal"];
  var modalReturn = {};
  // Safari 点按钮时不会把焦点放到按钮上：记下最近点过的按钮，弹窗关闭后焦点送回它
  var lastClicked = null;
  document.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("button, a[href]"); if (b) lastClicked = b; }, true);
  function openModalEl(id, focusEl) {
    var ov = $(id);
    var wasHidden = ov.classList.contains("hidden");
    if (wasHidden) {
      var ae = document.activeElement;
      modalReturn[id] = ae && ae !== document.body ? ae : (lastClicked && !ov.contains(lastClicked) ? lastClicked : ae);
    }
    ov.classList.remove("hidden");
    syncInert();
    var target = focusEl || ov.querySelector(".modal");
    if (target && target.focus) target.focus();
  }
  function closeModalEl(id) {
    var ov = $(id);
    if (ov.classList.contains("hidden")) return false;
    var focusInside = ov.contains(document.activeElement) || document.activeElement === document.body || !document.activeElement;
    ov.classList.add("hidden");
    syncInert();
    var back = modalReturn[id];
    modalReturn[id] = null;
    if (focusInside && back && back.focus && document.body.contains(back) && !back.closest(".hidden")) back.focus();
    return true;
  }
  function openModalId() {
    for (var i = 0; i < MODAL_IDS.length; i++) if (!$(MODAL_IDS[i]).classList.contains("hidden")) return MODAL_IDS[i];
    return null;
  }
  function syncInert() {
    var open = openModalId();
    var bg = [document.querySelector(".skip-link"), document.querySelector(".topbar"), $("layout"), document.querySelector(".mobile-tabs")];
    MODAL_IDS.forEach(function (id) { if (id !== open) bg.push($(id)); });
    bg.forEach(function (el) {
      if (!el) return;
      if (open) { el.setAttribute("inert", ""); el.setAttribute("aria-hidden", "true"); }
      else { el.removeAttribute("inert"); el.removeAttribute("aria-hidden"); }
    });
  }
  // 旧浏览器不支持 inert 时的兜底：Tab 在弹窗内循环
  function trapTab(e) {
    var id = openModalId();
    if (!id || e.key !== "Tab") return;
    var box = $(id).querySelector(".modal");
    var items = Array.prototype.filter.call(box.querySelectorAll("button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex='-1'])"), function (el) {
      return !el.disabled && el.offsetParent !== null;
    });
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1];
    if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); return; }
    if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* ---------- 设置弹窗 ---------- */
  function openSettings(focusKey) {
    $("set-lang").value = state.lang;
    $("set-theme").value = state.theme;
    $("set-diff").checked = state.diffHl;
    var cfg = getAIConfig();
    $("set-provider").value = cfg.provider;
    $("set-endpoint").value = cfg.endpoint;
    $("set-model").value = cfg.model;
    $("set-apikey").value = cfg.key;
    $("settings-msg").textContent = "";
    openModalEl("settings-modal", focusKey === true ? $("set-apikey") : null);
  }
  // 换服务商：选 DeepSeek 时自动填好地址和模型；换成其他时清掉 DeepSeek 的默认值，留给使用者填写
  function onProviderChange() {
    if ($("set-provider").value === "deepseek") {
      $("set-endpoint").value = DEEPSEEK.endpoint;
      $("set-model").value = DEEPSEEK.model;
    } else {
      if (isDeepseekUrl($("set-endpoint").value)) $("set-endpoint").value = "";
      if ($("set-model").value === DEEPSEEK.model) $("set-model").value = "";
      $("set-endpoint").focus();
    }
  }
  // 对话区顶部的「对话功能是可选的」提示卡：未填密钥时显示
  function updateSetupCard() {
    $("chat-setup").classList.toggle("hidden", hasAIConfig());
  }
  var INTRO_ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    batch: '<path d="M5 4h10l4 4v12H5z"/><path d="M8 11h8M8 14h8M8 17h5"/>',
    favs: '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M9 9h6M9 13h6"/>',
    history: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    stats: '<path d="M5 20V10M10 20V4M15 20v-7M20 20v-11"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.5v.6"/><path d="M12 16.8v.2"/>',
  };
  function renderIntro() {
    var box = $("intro-features");
    box.innerHTML = "";
    var f = t("introFeatures");
    ["search", "batch", "favs", "stats", "history", "chat", "help"].forEach(function (k) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "intro-item";
      b.setAttribute("data-intro", k);
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + INTRO_ICONS[k] + "</svg>";   // 固定图形，不含外部文本
      var txt = document.createElement("span");
      txt.className = "intro-item-text";
      var name = document.createElement("b");
      name.textContent = f[k][0];
      var desc = document.createElement("small");
      desc.textContent = f[k][1];
      txt.appendChild(name);
      txt.appendChild(desc);
      b.appendChild(txt);
      box.appendChild(b);
    });
  }
  function openIntro() { renderIntro(); openModalEl("intro-modal"); }
  function introAction(k) {
    closeIntro();
    if (k === "search") { setView("search"); $("search-input").focus(); }
    else if (k === "batch") { setView("search"); setBatchMode(true); }
    else if (k === "favs") { setView("search"); setFavView(true); }
    else if (k === "stats") openStats();
    else if (k === "history") { setView("chat"); openHistoryPanel(); }
    else if (k === "chat") { if (hasAIConfig()) { setView("chat"); $("chat-input").focus(); } else openSettings(true); }
    else if (k === "help") openHelp();
  }
  function closeIntro() {
    if (!closeModalEl("intro-modal")) return;
    localStorage.setItem("qh_intro_seen", "1");
  }
  function closeSettings() { closeModalEl("settings-modal"); }

  /* ---------- 帮助弹窗：首次访问自动弹出一次，之后只在点「?」时显示 ---------- */
  var HELP_ICONS = {
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    ipa: '<path d="M4 18 8.5 6h1L14 18M5.6 14h6.8"/><path d="M16 10c1.3-1 4-1 4 1.2V18M20 14c-2.5-.4-4.2.3-4.2 2s2.3 2.2 4.2.6"/>',
    backup: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19h14"/>',
    focus: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="0.8"/>',
  };
  function iconNode(k) {
    var span = document.createElement("span");
    span.className = "help-ico";
    span.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + (INTRO_ICONS[k] || HELP_ICONS[k] || "") + "</svg>";   // 固定图形
    return span;
  }
  function renderHelp() {
    var list = $("help-features");
    list.innerHTML = "";
    t("helpItems").forEach(function (it) {
      var li = document.createElement("li");
      li.appendChild(iconNode(it[0]));
      var tx = document.createElement("span");
      var b = document.createElement("b");
      b.textContent = it[1];
      var sm = document.createElement("small");
      sm.textContent = it[2];
      tx.appendChild(b);
      tx.appendChild(sm);
      li.appendChild(tx);
      list.appendChild(li);
    });
    var marks = $("help-marks");
    marks.innerHTML = "";
    var smp = t("helpMarkSamples");
    t("helpMarkItems").forEach(function (it) {
      var li = document.createElement("li");
      var sample = document.createElement("span");
      sample.className = "help-sample";
      var el;
      if (it[0] === "dif" || it[0] === "case") { el = document.createElement("mark"); el.className = "dif dif-" + (it[0] === "dif" ? "diff" : "case"); }
      else { el = document.createElement("span"); el.className = { missing: "src-missing", draft: "draft-tag", acu: "acu-tag", note: "msg-avatar-name" }[it[0]]; }
      el.textContent = smp[it[0]];
      sample.appendChild(el);
      li.appendChild(sample);
      var tx = document.createElement("span");
      tx.textContent = it[1];
      li.appendChild(tx);
      marks.appendChild(li);
    });
    var notes = $("help-notes");
    notes.innerHTML = "";
    t("helpNoteItems").forEach(function (n) {
      var li = document.createElement("li");
      li.textContent = n;
      notes.appendChild(li);
    });
  }
  function openHelp() { renderHelp(); openModalEl("help-modal"); }
  function closeHelp() {
    if (!closeModalEl("help-modal")) return;
    localStorage.setItem("qh_intro_seen", "1");
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    var debounceTimer = null;
    $("search-input").addEventListener("input", function (e) {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(function () {
        state.query = e.target.value;
        renderResults();
      }, 120);
    });
    $("category-select").addEventListener("change", function (e) {
      state.category = e.target.value;
      renderResults();
    });
    document.querySelectorAll("[data-example]").forEach(function (b) {
      b.addEventListener("click", function () {
        $("search-input").value = b.getAttribute("data-example");
        state.query = $("search-input").value;
        renderResults();
      });
    });

    // 结果卡片：复制译名，或点卡片 / 按钮加入对话
    $("results").addEventListener("click", function (e) {
      if (e.target.closest("[data-more]")) { paging.n += PAGE_STEP; renderResults(); return; }
      var ip = e.target.closest("[data-ipa]");
      if (ip) { toggleIpa(ip); return; }
      var cp = e.target.closest("[data-copy]");
      if (cp) { copyText(cp.getAttribute("data-copy")); return; }
      var fv = e.target.closest("[data-fav]");
      if (fv) { toggleFav(fv.getAttribute("data-fav")); return; }
      var lk = e.target.closest("[data-link]");
      if (lk) { var lr = TERM_BY_ID[lk.getAttribute("data-link")]; if (lr) copyText(termLink(lr), t("linkCopied")); return; }
      var btn = e.target.closest("[data-detail]");
      if (btn) { selectTerm(btn.getAttribute("data-detail")); return; }
      var card = e.target.closest(".term-card");
      if (card && !(window.getSelection && String(window.getSelection()).length)) selectTerm(card.getAttribute("data-id"));
    });

    // 批量查词
    $("btn-batch").addEventListener("click", function () { setBatchMode(!batch.on); });
    $("btn-batch-run").addEventListener("click", runBatch);
    $("btn-batch-example").addEventListener("click", function () { $("batch-input").value = t("batchExample"); runBatch(); });
    $("btn-batch-clear").addEventListener("click", function () { $("batch-input").value = ""; batch.result = null; renderResults(); $("batch-input").focus(); });
    $("batch-single").addEventListener("change", function () { if (batch.result) runBatch(); });
    $("batch-input").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runBatch(); }
    });
    $("batch-marked").addEventListener("click", function (e) {
      var m = e.target.closest("[data-goto]");
      if (!m) return;
      var card = document.querySelector('#results .term-card[data-id="' + m.getAttribute("data-goto").replace(/["\\]/g, "") + '"]');
      if (!card) return;
      card.scrollIntoView({ block: "center", behavior: "smooth" });
      card.classList.remove("flash"); void card.offsetWidth; card.classList.add("flash");
    });
    $("btn-batch-favall").addEventListener("click", function () { if (lastShownList.length) favAll(lastShownList); });
    $("btn-batch-export").addEventListener("click", function () { if (lastShownList.length) exportFavs(lastShownList, t("batchExportName")); });

    // 译名统计
    $("btn-stats").addEventListener("click", openStats);
    $("btn-stats-close").addEventListener("click", closeStats);
    $("stats-modal").addEventListener("click", function (e) {
      if (e.target === $("stats-modal")) { closeStats(); return; }
      var so = e.target.closest("[data-stat-sort]");
      if (so) { statsUI.sort = so.getAttribute("data-stat-sort"); renderStats(); return; }
      var st = e.target.closest("[data-stat]");
      if (st) applyStatFilter(st.getAttribute("data-stat"), st.getAttribute("data-cat") || "");
    });
    $("stats-modal").addEventListener("pointerover", function (e) { var el = e.target.closest("[data-tip-value]"); if (el) showTip(el); else hideTip(); });
    $("stats-modal").addEventListener("focusin", function (e) { var el = e.target.closest("[data-tip-value]"); if (el) showTip(el); else hideTip(); });
    $("stats-modal").addEventListener("pointerleave", hideTip);
    $("btn-stats-export").addEventListener("click", exportStats);
    $("btn-stat-clear").addEventListener("click", clearStatFilter);
    $("btn-stat-back").addEventListener("click", openStats);
    $("btn-stat-export-list").addEventListener("click", function () { if (lastShownList.length) exportFavs(lastShownList, t("statListName")); });

    // 备份与换设备
    $("btn-backup-export").addEventListener("click", exportBackup);
    $("btn-backup-import").addEventListener("click", function () { $("backup-file").value = ""; $("backup-file").click(); });
    $("backup-file").addEventListener("change", function () { importBackupFile($("backup-file").files && $("backup-file").files[0]); });
    $("btn-history-backup").addEventListener("click", function () { closeHistoryPanel(); openBackup(); });
    $("btn-fav-backup").addEventListener("click", openBackup);

    // 我的词表：切换只看收藏 / 导出表格
    $("btn-favs").addEventListener("click", function () { setFavView(!state.favView); });
    $("btn-export").addEventListener("click", function () { if (lastShownList.length) exportFavs(lastShownList); });
    // 词条链接：同一页面里改了地址栏的 #t=编号 时也跟着定位
    window.addEventListener("hashchange", openFromLink);

    // 聊天面板：新对话 / 收起或移除词条 / 复制 / 重试
    $("btn-new-chat").addEventListener("click", clearChat);
    // 查询历史
    $("btn-history").addEventListener("click", function () {
      if ($("history-panel").classList.contains("hidden")) openHistoryPanel(); else closeHistoryPanel();
    });
    $("btn-history-close").addEventListener("click", closeHistoryPanel);
    $("btn-history-clear").addEventListener("click", clearHistory);
    $("history-search").addEventListener("input", function (e) { historyUI.query = e.target.value; renderHistory(); });
    Array.prototype.forEach.call(document.querySelectorAll("[data-hgroup]"), function (b) {
      b.addEventListener("click", function () { historyUI.group = b.getAttribute("data-hgroup"); renderHistory(); });
    });
    $("history-list").addEventListener("click", function (e) {
      var del = e.target.closest("[data-del]");
      if (del) { deleteHistoryEntry(del.getAttribute("data-del")); return; }
      var ex = e.target.closest("[data-export]");
      if (ex) { exportConversation(ex.getAttribute("data-export")); return; }
      var op = e.target.closest("[data-open]");
      if (op) openHistoryEntry(op.getAttribute("data-open"));
    });
    $("chat-context").addEventListener("click", function (e) {
      var ip = e.target.closest("[data-ipa]");
      if (ip) { toggleIpa(ip); return; }
      var cp = e.target.closest("[data-copy]");
      if (cp) { copyText(cp.getAttribute("data-copy")); return; }
      if (e.target.closest('[data-action="fav"]')) { if (chat.term) toggleFav(chat.term.id); return; }
      if (e.target.closest('[data-action="copy-link"]')) { if (chat.term) copyText(termLink(chat.term), t("linkCopied")); return; }
      if (e.target.closest('[data-action="clear-term"]')) { clearTerm(); return; }
      if (e.target.closest('[data-action="toggle-term"]')) { chat.ctxCollapsed = !chat.ctxCollapsed; renderContextBar(); }
    });
    $("chat-messages").addEventListener("click", function (e) {
      var se = sentOn() && e.target.closest(".sent");
      if (se && !(window.getSelection && String(window.getSelection()).length)) {
        var mi = Number(se.closest(".msg").getAttribute("data-mi")), sn = Number(se.getAttribute("data-s"));
        chat.activeSent = (chat.activeSent && chat.activeSent.mi === mi && chat.activeSent.s === sn) ? null : { mi: mi, s: sn };
        applyActiveSent();
        return;
      }
      var ex = e.target.closest("[data-expand-msg]");
      if (ex) {
        var msg = ex.closest(".msg");
        Array.prototype.forEach.call(msg.querySelectorAll("details.msg-sec"), function (d) { d.open = true; });
        ex.parentNode.removeChild(ex);
        return;
      }
      var cm = e.target.closest("[data-copy-msg]");
      if (cm) {
        var m = chat.messages[Number(cm.getAttribute("data-copy-msg"))];
        if (m) copyText(plainReply(m.content));
        return;
      }
      var btn = e.target.closest('[data-action="retry"]');
      if (btn) retryLast();
    });
    // 常用问法：只填入输入框，不自动发送
    document.querySelectorAll("[data-quick]").forEach(function (b) {
      b.addEventListener("click", function () {
        var input = $("chat-input");
        input.value = t(b.getAttribute("data-quick"));
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      });
    });
    document.querySelectorAll("[data-view-btn]").forEach(function (b) {
      b.addEventListener("click", function () { setView(b.getAttribute("data-view-btn")); });
    });

    // 输入与发送
    $("chat-form").addEventListener("submit", function (e) {
      e.preventDefault();
      submitFromInput();
    });
    $("chat-messages").addEventListener("keydown", function (e) {
      if (!sentOn() || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
      var body = e.target.closest && e.target.closest(".msg-body");
      if (!chat.activeSent) {
        if (!body) return;
        chat.activeSent = { mi: Number(body.closest(".msg").getAttribute("data-mi")), s: 0 };
        applyActiveSent();
      } else moveSent(e.key === "ArrowDown" ? 1 : -1);
      e.preventDefault();
    });
    $("chat-input").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        submitFromInput();
      }
    });

    $("btn-lang").addEventListener("click", function () {
      state.lang = state.lang === "zh" ? "en" : "zh";
      localStorage.setItem("qh_lang", state.lang);
      applyI18n();
      applyTheme();
    });
    $("btn-theme").addEventListener("click", function () {
      state.theme = state.theme === "light" ? "dark" : "light";
      localStorage.setItem("qh_theme", state.theme);
      applyTheme();
    });
    $("btn-help").addEventListener("click", openHelp);
    $("btn-help-close").addEventListener("click", closeHelp);
    $("btn-help-ok").addEventListener("click", closeHelp);
    $("help-modal").addEventListener("click", function (e) {
      if (e.target === $("help-modal")) closeHelp();
    });
    $("btn-settings").addEventListener("click", function () { openSettings(); });
    $("set-provider").addEventListener("change", onProviderChange);
    $("btn-focus").addEventListener("click", toggleReading);
    FOCUS_KEYS.forEach(function (k) {
      $("set-focus-" + k).addEventListener("change", function () {
        state.focusOpts[k] = $("set-focus-" + k).checked;
        saveReading();
        applyFocus();
      });
    });
    $("set-diff").addEventListener("change", function () {
      state.diffHl = $("set-diff").checked;
      localStorage.setItem("qh_diff_hl", state.diffHl ? "1" : "0");
      renderResults();
      renderContextBar();
    });
    $("btn-setup").addEventListener("click", function () { openSettings(true); });
    $("intro-features").addEventListener("click", function (e) {
      var it = e.target.closest("[data-intro]");
      if (it) introAction(it.getAttribute("data-intro"));
    });
    $("btn-intro-close").addEventListener("click", closeIntro);
    $("btn-home").addEventListener("click", goHome);
    $("home-link").addEventListener("click", function (e) { e.preventDefault(); goHome(); });
    $("intro-modal").addEventListener("click", function (e) { if (e.target === $("intro-modal")) closeIntro(); });
    $("btn-settings-close").addEventListener("click", closeSettings);
    $("settings-modal").addEventListener("click", function (e) {
      if (e.target === $("settings-modal")) closeSettings();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (chat.activeSent && !openModalId()) { chat.activeSent = null; applyActiveSent(); }
        closeSettings(); closeHelp(); closeIntro(); closeStats(); closeHistoryPanel();
      }
      trapTab(e);
    });

    $("btn-save-settings").addEventListener("click", function () {
      state.lang = $("set-lang").value;
      state.theme = $("set-theme").value;
      localStorage.setItem("qh_lang", state.lang);
      localStorage.setItem("qh_theme", state.theme);
      localStorage.setItem("qh_ai_provider", $("set-provider").value);
      localStorage.setItem("qh_ai_endpoint", $("set-endpoint").value.trim());
      localStorage.setItem("qh_ai_model", $("set-model").value.trim());
      var key = $("set-apikey").value.trim();
      if (key) localStorage.setItem("qh_ai_key", key);
      applyI18n();
      applyTheme();
      updateSetupCard();
      if (hasAIConfig() && $("chat-status").textContent === t("needKey")) setStatus("");
      $("settings-msg").textContent = t("saved");
    });
    $("btn-clear-key").addEventListener("click", function () {
      localStorage.removeItem("qh_ai_key");
      $("set-apikey").value = "";
      updateSetupCard();
      $("settings-msg").textContent = t("keyCleared");
    });
  }

  /* ---------- 启动 ---------- */
  fillCategories();
  bind();
  applyI18n();
  applyTheme();
  applyFocus();
  setView("search");
  updateFavButton();
  linkReady = true;
  var openedByLink = openFromLink();
  updateSetupCard();
  // 新用户第一次到首页时弹一次功能选择；从分享链接进来的先看词条，回首页时再弹
  if (!openedByLink && !localStorage.getItem("qh_intro_seen")) openIntro();

  /* 离线缓存：只在正式网站（https）启用；本地预览默认不启用，免得改代码后看到旧文件（加 ?sw=1 可在本地测试） */
  if ("serviceWorker" in navigator && (location.protocol === "https:" || /[?&]sw=1\b/.test(location.search))) {
    window.addEventListener("load", function () {
      var hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register("sw.js").then(function () {
        if (hadController) return;
        navigator.serviceWorker.addEventListener("controllerchange", function () { showToast(t("offlineReady")); });
      }).catch(function () {});
    });
  }
})();
