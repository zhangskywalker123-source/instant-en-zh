/*
 * 即时英译中 — 通用界面词典 + 站点增强包
 *
 * 分三层：
 *   1. 通用层（COMMON）  —— 所有网站通用的界面词与相对时间，如 "2 days ago" -> "2 天前"
 *   2. 站点层（PACKS）   —— 命中特定域名时加载的专用术语表，目前内置 GitHub
 *   3. 兜底层           —— 命中不了就返回 null，交给 AI 翻译
 *
 * 为什么界面词不用 AI 翻：AI 会把 Blame 翻成「责备」、Fork 翻成「叉子」。
 * 界面术语必须靠固定词典才准，AI 只负责真正的自然语言。
 */
(function (root) {
  'use strict';

  var CFG = root.UT;
  if (!CFG) return;

  /* ================= 通用层：相对时间 ================= */

  var TIME_UNIT = {
    second: '秒', minute: '分钟', hour: '小时', day: '天',
    week: '周', month: '个月', year: '年'
  };

  var TIME_MISC = {
    'just now': '刚刚',
    'right now': '刚刚',
    'a moment ago': '刚刚',
    'yesterday': '昨天',
    'today': '今天',
    'tomorrow': '明天',
    'last night': '昨晚',
    'last week': '上周',
    'last month': '上个月',
    'last year': '去年',
    'this week': '本周',
    'this month': '本月',
    'this year': '今年',
    'next week': '下周',
    'next month': '下个月',
    'next year': '明年'
  };

  function translateRelativeTime(core) {
    var low = core.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(TIME_MISC, low)) return TIME_MISC[low];

    var m = core.match(/^(?:about\s+|over\s+|almost\s+|nearly\s+)?(\d+|a|an)\s+(second|minute|hour|day|week|month|year)s?\s+ago$/i);
    if (m) {
      var n = /^(a|an)$/i.test(m[1]) ? '1' : m[1];
      return n + ' ' + TIME_UNIT[m[2].toLowerCase()] + '前';
    }
    m = core.match(/^in\s+(?:about\s+|over\s+)?(\d+|a|an)\s+(second|minute|hour|day|week|month|year)s?$/i);
    if (m) {
      var n2 = /^(a|an)$/i.test(m[1]) ? '1' : m[1];
      return n2 + ' ' + TIME_UNIT[m[2].toLowerCase()] + '后';
    }
    m = core.match(/^in\s+(\d+)\s+(second|minute|hour|day|week|month|year)s$/i);
    if (m) {
      return m[1] + ' ' + TIME_UNIT[m[2].toLowerCase()] + '后';
    }
    return null;
  }

  /* ================= 通用层：跨站界面词 ================= */
  /* 只收那些「不管什么网站，译法都唯一」的词，避免误伤正文 */

  var COMMON = {
    'Loading': '加载中',
    'Loading...': '加载中…',
    'Loading…': '加载中…',
    'Please wait': '请稍候',
    'Please wait...': '请稍候…',
    'Search': '搜索',
    'Search...': '搜索…',
    'Sign in': '登录',
    'Sign up': '注册',
    'Sign out': '退出登录',
    'Log in': '登录',
    'Log out': '退出登录',
    'Login': '登录',
    'Logout': '退出登录',
    'Register': '注册',
    'Cancel': '取消',
    'Close': '关闭',
    'Confirm': '确认',
    'Submit': '提交',
    'Save': '保存',
    'Delete': '删除',
    'Edit': '编辑',
    'Remove': '移除',
    'Add': '添加',
    'Next': '下一步',
    'Previous': '上一步',
    'Back': '返回',
    'Continue': '继续',
    'Finish': '完成',
    'Done': '完成',
    'Skip': '跳过',
    'Retry': '重试',
    'Try again': '重试',
    'Refresh': '刷新',
    'Reload': '重新加载',
    'Copy': '复制',
    'Download': '下载',
    'Upload': '上传',
    'Share': '分享',
    'Print': '打印',
    'Accept': '接受',
    'Decline': '拒绝',
    'Yes': '是',
    'No': '否',
    'OK': '确定',
    'Read more': '阅读更多',
    'Show more': '显示更多',
    'Show less': '收起',
    'Load more': '加载更多',
    'See more': '查看更多',
    'View all': '查看全部',
    'Learn more': '了解更多',
    'More': '更多',
    'Menu': '菜单',
    'Home': '首页',
    'About': '关于',
    'Contact': '联系我们',
    'Help': '帮助',
    'Privacy Policy': '隐私政策',
    'Terms of Service': '服务条款',
    'Terms of Use': '使用条款',
    'Cookie Policy': 'Cookie 政策',
    'Sign in with Google': '使用 Google 登录',
    'Sign in with GitHub': '使用 GitHub 登录',
    'Forgot password?': '忘记密码？',
    'Email': '邮箱',
    'Email address': '邮箱地址',
    'Password': '密码',
    'Username': '用户名',
    'Remember me': '记住我',
    'No results': '无结果',
    'No results found': '未找到结果',
    'Nothing here': '这里什么都没有',
    'Page not found': '页面未找到',
    'Something went wrong': '出错了',
    'You are offline': '你已离线',
    'New': '新建',
    'All': '全部',
    'None': '无',
    'Enabled': '已启用',
    'Disabled': '已禁用',
    'On': '开',
    'Off': '关',
    'Settings': '设置',
    'Account': '账户',
    'Profile': '个人资料',
    'Notifications': '通知',
    'Language': '语言',
    'Theme': '主题',
    'Dark': '深色',
    'Light': '浅色',
    'Auto': '自动',
    'Default': '默认',
    'Public': '公开',
    'Private': '私有',
    'Required': '必填',
    'Optional': '可选',
    'Free': '免费',
    'Trial': '试用',
    'Upgrade': '升级',
    'Subscribe': '订阅',
    'Unsubscribe': '取消订阅',
    'Follow': '关注',
    'Unfollow': '取消关注',
    'Like': '喜欢',
    'Unlike': '取消喜欢',
    'Comment': '评论',
    'Comments': '评论',
    'Reply': '回复',
    'Reply all': '全部回复',
    'Forward': '转发',
    'Archive': '归档',
    'Report': '举报',
    'Block': '屏蔽',
    'Mute': '静音',
    'Unmute': '取消静音',
    'Play': '播放',
    'Pause': '暂停',
    'Stop': '停止',
    'Full screen': '全屏',
    'Exit full screen': '退出全屏',
    'Zoom in': '放大',
    'Zoom out': '缩小',
    'Reset': '重置',
    'Apply': '应用',
    'Clear': '清除',
    'Clear all': '全部清除',
    'Select all': '全选',
    'Deselect all': '取消全选',
    'Expand': '展开',
    'Collapse': '折叠',
    'Expand all': '全部展开',
    'Collapse all': '全部折叠',
    'Previous page': '上一页',
    'Next page': '下一页',
    'First page': '首页',
    'Last page': '末页',
    'Page': '页',
    'of': '共',
    'items': '项',
    'items per page': '每页项数',
    'Sort by': '排序方式',
    'Filter': '筛选',
    'Filters': '筛选条件',
    'Newest': '最新',
    'Oldest': '最早',
    'Popular': '最热门',
    'Recommended': '推荐',
    'Trending': '趋势',
    'Welcome': '欢迎',
    'Get started': '开始使用',
    'Documentation': '文档',
    'Support': '支持',
    'FAQ': '常见问题',
    'Changelog': '更新日志',
    'Release notes': '发行说明',
    'Version': '版本',
    'Update available': '有可用更新',
    'Update now': '立即更新',
    'Later': '稍后',
    'Never': '从不',
    'Always': '总是',
    'Sometimes': '有时',
    'Today': '今天',
    'Yesterday': '昨天',
    'This week': '本周',
    'This month': '本月',

    /* ===== 2026-10 截图巡检补充（通用界面词） ===== */
    'Featured': '精选',
    'Apps': '应用',
    'App': '应用',
    'Feed': '动态',
    'Getting started': '入门',
    'Dashboard': '仪表盘',
    'Overview': '概览',
    'Recently added': '最近添加',
    'Complete': '完成',
    'Copied': '已复制',
    'Rename': '重命名',
    'Sort': '排序',
    'Open': '打开',
    'Get started for free': '免费开始使用'
  };

  /* ================= GitHub 站点增强包 ================= */

var GH_EXACT = {
    /* ===== 顶部导航 / 全局 ===== */
    'Pull requests': '拉取请求',
    'Issues': '议题',
    'Marketplace': '应用市场',
    'Explore': '探索',
    'Notifications': '通知',
    'Codespaces': '代码空间',
    'Sponsors': '赞助',
    'Settings': '设置',
    'Sign in': '登录',
    'Sign up': '注册',
    'Sign out': '退出登录',
    'Sign in to GitHub': '登录 GitHub',
    'Create your account': '创建你的账户',
    'Search or jump to...': '搜索或跳转…',
    'Search or jump to…': '搜索或跳转…',
    'Search or jump to': '搜索或跳转',
    'Type / to search': '按 / 键搜索',
    'Search': '搜索',
    'Home': '首页',
    'Dashboard': '仪表盘',
    'Your repositories': '你的仓库',
    'Your organizations': '你的组织',
    'Your projects': '你的项目',
    'Your stars': '你的星标',
    'Your gists': '你的代码片段',
    'Your profile': '你的个人资料',
    'Create new...': '新建…',
    'New repository': '新建仓库',
    'Import repository': '导入仓库',
    'New codespace': '新建代码空间',
    'New gist': '新建代码片段',
    'New organization': '新建组织',
    'New project': '新建项目',
    'Feature preview': '功能预览',
    'Upgrade': '升级',
    'Manage': '管理',
    'Try free': '免费试用',
    'Back to top': '返回顶部',
    'Skip to content': '跳到主要内容',

    /* ===== 仓库标签页 ===== */
    'Code': '代码',
    'Discussions': '讨论',
    'Actions': '操作',
    'Projects': '项目',
    'Wiki': '维基',
    'Security': '安全',
    'Insights': '洞察',
    'Pulse': '动态',
    'Contributors': '贡献者',
    'Community': '社区',
    'Releases': '发行版',
    'Packages': '软件包',
    'Tags': '标签',
    'Branches': '分支',
    'Environments': '环境',
    'Deployments': '部署',
    'Activity': '动态',
    'Milestones': '里程碑',
    'Labels': '标签',
    'Network': '网络',
    'Forks': '复刻',

    /* ===== 按钮 / 操作 ===== */
    'Watch': '关注',
    'Unwatch': '取消关注',
    'Star': '星标',
    'Starred': '已星标',
    'Unstar': '取消星标',
    'Fork': '复刻',
    'Clone': '克隆',
    'Download ZIP': '下载 ZIP',
    'Go to file': '转到文件',
    'Add file': '添加文件',
    'Create new file': '新建文件',
    'Upload files': '上传文件',
    'Find file': '查找文件',
    'Edit': '编辑',
    'Edit this file': '编辑此文件',
    'Delete': '删除',
    'Delete file': '删除文件',
    'Raw': '原始内容',
    'Blame': '追溯',
    'History': '历史',
    'Copy': '复制',
    'Copy path': '复制路径',
    'Copy permalink': '复制永久链接',
    'Copy raw contents': '复制原始内容',
    'Cancel': '取消',
    'Save': '保存',
    'Save changes': '保存更改',
    'Commit changes': '提交更改',
    'Commit': '提交',
    'Commit new file': '提交新文件',
    'Commit message': '提交信息',
    'Extended description': '详细描述',
    'Update': '更新',
    'Merge': '合并',
    'Merge pull request': '合并拉取请求',
    'Confirm merge': '确认合并',
    'Squash and merge': '压缩合并',
    'Confirm squash and merge': '确认压缩合并',
    'Rebase and merge': '变基合并',
    'Confirm rebase and merge': '确认变基合并',
    'Enable auto-merge': '启用自动合并',
    'Close': '关闭',
    'Close issue': '关闭议题',
    'Close with comment': '关闭并评论',
    'Close pull request': '关闭拉取请求',
    'Reopen': '重新打开',
    'Reopen issue': '重新打开议题',
    'Reopen pull request': '重新打开拉取请求',
    'Comment': '评论',
    'Approve': '批准',
    'Approve and run': '批准并运行',
    'Request changes': '请求更改',
    'Submit review': '提交评审',
    'Assign': '指派',
    'Assignees': '指派给',
    'Assign yourself': '指派给自己',
    'Reviewers': '评审者',
    'Lock': '锁定',
    'Unlock': '解锁',
    'Pin': '置顶',
    'Unpin': '取消置顶',
    'Transfer': '转移',
    'Archive': '归档',
    'Unarchive': '取消归档',
    'Report abuse': '举报滥用',
    'Report repository': '举报仓库',
    'New issue': '新建议题',
    'New pull request': '新建拉取请求',
    'Compare': '比较',
    'Compare & pull request': '比较并创建拉取请求',
    'Contribute': '贡献',
    'Sync fork': '同步复刻',
    'Fetch upstream': '拉取上游',
    'Create': '创建',
    'New': '新建',
    'Add': '添加',
    'Remove': '移除',
    'Rename': '重命名',
    'Duplicate': '创建副本',
    'Download': '下载',
    'Upload': '上传',
    'Refresh': '刷新',
    'Retry': '重试',
    'Try again': '重试',
    'Continue': '继续',
    'Back': '返回',
    'Next': '下一步',
    'Previous': '上一步',
    'See more': '查看更多',
    'Show more': '显示更多',
    'Show less': '收起',
    'Load more': '加载更多',
    'View all': '查看全部',
    'Dismiss': '关闭',
    'Learn more': '了解更多',
    'Read more': '阅读更多',
    'Get started': '开始使用',
    'Documentation': '文档',
    'Guide': '指南',
    'Support': '支持',
    'Feedback': '反馈',
    'Contact us': '联系我们',
    'More': '更多',
    'Newer': '更新',
    'Older': '更早',
    'Sponsor': '赞助',
    'Used by': '使用者',

    /* ===== Issue / PR 状态与筛选 ===== */
    'Open': '打开',
    'Opened': '已打开',
    'Closed': '已关闭',
    'Merged': '已合并',
    'Draft': '草稿',
    'All': '全部',
    'Author': '作者',
    'Assignee': '指派给',
    'Mentioned': '提及',
    'Review requested': '请求评审',
    'Reviewed by': '评审人',
    'Sort': '排序',
    'Newest': '最新',
    'Oldest': '最早',
    'Most commented': '评论最多',
    'Least commented': '评论最少',
    'Recently updated': '最近更新',
    'Least recently updated': '最久未更新',
    'Best match': '最佳匹配',
    'Most reactions': '表情最多',
    'Most recent': '最新',
    'Filter': '筛选',
    'Filters': '筛选条件',
    'Clear': '清除',
    'Clear filter': '清除筛选',
    'Clear filters': '清除筛选',
    'Showing': '显示',
    'of': '共',
    'results': '条结果',
    'No results': '无结果',
    'No results matched your search.': '没有匹配的搜索结果。',
    'Loading': '加载中',
    'Loading...': '加载中…',
    'Loading…': '加载中…',

    /* ===== PR 详情 ===== */
    'Conversation': '对话',
    'Commits': '提交',
    'Checks': '检查',
    'Files changed': '文件变更',
    'Reviews': '评审',
    'This branch has no conflicts with the base branch': '此分支与目标分支没有冲突',
    'This branch has conflicts that must be resolved': '此分支存在必须解决的冲突',
    'Resolve conflicts': '解决冲突',
    'Add a comment': '添加评论',
    'Leave a comment': '留下评论',
    'Write': '编写',
    'Preview': '预览',
    'Markdown is supported': '支持 Markdown',
    'Paste, drop or click to add files': '粘贴、拖放或点击以添加文件',
    'No description provided.': '未提供说明。',
    'No description provided': '未提供说明',
    'Add a description': '添加说明',
    'Ready for review': '可以评审',
    'Convert to draft': '转为草稿',
    'Convert to draft?': '转为草稿？',
    'Still in progress?': '仍在进行中？',
    'Mark as ready for review': '标记为可以评审',
    'Review changes': '评审更改',
    'View reviewed changes': '查看评审过的更改',
    'Show all reviewers': '显示所有评审者',
    'Hide all reviewers': '隐藏所有评审者',
    'Select reviewers': '选择评审者',
    'Request review from': '请求评审',
    'Changes requested': '已请求更改',
    'Approved': '已批准',
    'Commented': '已评论',
    'Suggested changes': '建议的更改',
    'Apply suggestion': '应用建议',
    'Commit suggestion': '提交建议',
    'Add suggestion to batch': '将建议加入批次',
    'Discard': '放弃',
    'Resolve conversation': '解决对话',
    'Unresolve conversation': '取消解决对话',
    'Show resolved': '显示已解决',
    'Hide resolved': '隐藏已解决',
    'Outdated': '已过时',
    'Viewed': '已查看',
    'Expand all': '全部展开',
    'Collapse all': '全部折叠',
    'Split': '分栏',
    'Unified': '统一',
    'Hide whitespace': '隐藏空白',
    'Show whitespace': '显示空白',

    /* ===== 提交 / 文件 ===== */
    'Latest commit': '最近提交',
    'Last commit': '最近提交',
    'Last commit date': '最近提交时间',
    'Last commit message': '最近提交信息',
    'Commit history': '提交历史',
    'File name': '文件名',
    'File size': '文件大小',
    'File mode': '文件模式',
    'Parent': '父级',
    'Lines': '行数',
    'Go back': '返回',
    'View file': '查看文件',
    'View raw': '查看原始内容',
    'Download raw file': '下载原始文件',
    'Edit in place': '就地编辑',
    'Open in github.dev': '在 github.dev 中打开',
    'Copy URL': '复制 URL',
    'Copy link': '复制链接',
    'Open in new tab': '在新标签页打开',
    'Open in new window': '在新窗口打开',
    'Permalink': '永久链接',

    /* ===== 表单 / 账户 ===== */
    'Email': '邮箱',
    'Email address': '邮箱地址',
    'Username': '用户名',
    'Username or email address': '用户名或邮箱地址',
    'Password': '密码',
    'Confirm password': '确认密码',
    'Forgot password?': '忘记密码？',
    'Full name': '全名',
    'Name': '名称',
    'Title': '标题',
    'Description': '描述',
    'Body': '正文',
    'Required': '必填',
    'Optional': '可选',
    'Public': '公开',
    'Private': '私有',
    'Confirm': '确认',
    'Enter': '输入',
    'Continue to sign in': '继续登录',

    /* ===== 设置页 ===== */
    'Public profile': '公开资料',
    'Profile': '个人资料',
    'Account': '账户',
    'Appearance': '外观',
    'Accessibility': '无障碍',
    'Billing and plans': '账单与套餐',
    'Billing': '账单',
    'Emails': '邮箱',
    'Password and authentication': '密码与认证',
    'Sessions': '会话',
    'SSH and GPG keys': 'SSH 与 GPG 密钥',
    'Organizations': '组织',
    'Repositories': '仓库',
    'Developer settings': '开发者设置',
    'Personal access tokens': '个人访问令牌',
    'Applications': '应用',
    'Authorized OAuth Apps': '已授权的 OAuth 应用',
    'Installed GitHub Apps': '已安装的 GitHub 应用',
    'Danger Zone': '危险区域',
    'Delete this repository': '删除此仓库',
    'Change repository visibility': '更改仓库可见性',
    'Transfer ownership': '转移所有权',
    'Visibility': '可见性',
    'Features': '功能',
    'Merge button': '合并按钮',
    'Default branch': '默认分支',
    'Social accounts': '社交账号',
    'Theme preferences': '主题偏好',
    'Single sign-on': '单点登录',
    'Default': '默认',
    'Theme': '主题',
    'Light': '浅色',
    'Dark': '深色',
    'Light high contrast': '浅色高对比度',
    'Dark high contrast': '深色高对比度',
    'Light colorblind': '浅色色盲友好',
    'Dark colorblind': '深色色盲友好',
    'Light dimmed': '浅色柔光',
    'Dark dimmed': '深色柔光',
    'Sync with system': '跟随系统',
    'Automation': '自动化',
    'Code, planning, and automation': '代码、规划与自动化',
    'Access': '访问',
    'Integrations': '集成',
    'Moderation': '审核',
    'Email notifications': '邮件通知',
    'Custom routing': '自定义路由',
    'Participating': '参与中',
    'Watching': '关注中',
    'Ignoring': '已忽略',
    'Bio': '个人简介',
    'Website': '网站',
    'Location': '位置',
    'Company': '公司',
    'Change username': '更改用户名',
    'Export account data': '导出账户数据',
    'Delete your account': '删除你的账户',
    'Update profile': '更新资料',
    'Save profile': '保存资料',
    'Profile picture': '头像',
    'Edit avatar': '编辑头像',

    /* ===== 仓库信息侧栏 ===== */
    'About': '关于',
    'Resources': '资源',
    'Languages': '语言',
    'Topics': '主题',
    'Stars': '星标',
    'Watchers': '关注者',
    'No description, website, or topics provided.': '未提供说明、网站或主题。',
    'Readme': '自述文件',
    'README': '自述文件',
    'License': '许可证',
    'Activity': '动态',
    'Releases': '发行版',
    'No releases published': '尚未发布任何发行版',
    'Packages': '软件包',
    'No packages published': '尚未发布任何软件包',
    'Custom properties': '自定义属性',
    'Report repository': '举报仓库',
    'Create a new release': '创建新发行版',
    'Latest': '最新',
    'Pre-release': '预发行版',
    'Public archive': '公开归档',
    'Public template': '公开模板',
    'Template': '模板',
    'Archived': '已归档',
    'Pinned': '已置顶',
    'Pinned repositories': '置顶仓库',
    'Customize your pins': '自定义置顶',

    /* ===== 空状态 / 提示 ===== */
    'Welcome to GitHub': '欢迎使用 GitHub',
    "You don't have any repositories yet": '你还没有任何仓库',
    'Create a repository': '创建仓库',
    'Nothing to see here': '这里什么都没有',
    'Get started by creating a new file': '从创建新文件开始',
    'This repository is empty.': '此仓库为空。',
    'Add a README file': '添加自述文件',
    'Choose a license': '选择许可证',
    'Set up your project': '设置你的项目',
    'Initial commit': '初始提交',
    'Add .gitignore': '添加 .gitignore',
    'Add a license': '添加许可证',
    'Your repositories will appear here': '你的仓库会显示在这里',
    'Start a new repository': '新建一个仓库',
    'Find a repository...': '查找仓库…',
    'Type to search': '输入以搜索',
    'Filter repositories': '筛选仓库',

    /* ===== 2026-10 截图巡检补充（仪表盘 / 应用市场） ===== */
    'No repositories found': '未找到仓库',
    'Create project': '创建项目',
    'Start a Copilot chat': '开始 Copilot 对话',
    'Complete your profile': '完善你的资料',
    'Start playlist': '开始播放列表',
    'Ask Copilot': '问 Copilot',
    'Start with GitHub Docs': '从 GitHub 文档开始',
    'Recommendations': '为你推荐',
    'GitHub Documentation': 'GitHub 文档',
    'About GitHub and Git': '关于 GitHub 和 Git',
    'How to create your first repository': '如何创建你的第一个仓库',
    'Creating a pull request': '创建拉取请求',
    'What is GitHub Copilot?': '什么是 GitHub Copilot？',
    'GitHub flow': 'GitHub 工作流',
    'Hello World exercise': 'Hello World 练习',
    'Copilot Chat Cookbook': 'Copilot 对话手册',
    'Download GitHub for Desktop': '下载 GitHub 桌面版',
    'Download Visual Studio with Copilot': '下载带 Copilot 的 Visual Studio',
    'Help for wherever you are on your journey': '无论学习旅程走到哪一步，都能在这里找到帮助',
    'No matching repositories': '没有匹配的仓库',
    'Sort by': '排序方式',
    'Name': '名称',
    'Last updated': '最近更新',
    'Size': '大小',
    'Select a repository': '选择仓库',
    'Something went wrong': '出错了',
    'Please try again later': '请稍后重试',
    'You are not authorized to access this page': '你无权访问此页面',
    'Page not found': '页面未找到',
    'Return to the home page': '返回首页',

    /* ===== 贡献 / 时间线 ===== */
    'contributions in the last year': '过去一年的贡献',
    'Contribution activity': '贡献动态',
    'Less': '少',
    'More': '多',
    'joined GitHub': '加入 GitHub',
    'Follow': '关注',
    'Unfollow': '取消关注',
    'Followers': '关注者',
    'Following': '正在关注',
    'Block or report': '屏蔽或举报',
    'Sponsor this user': '赞助此用户',
    'achievements': '成就',
    'Highlights': '亮点',
    'Organizations': '组织',
    'Overview': '概览',
    'Popular repositories': '热门仓库'
  };

var GH_PATTERNS = [
    [/^(?:View all|See all)\s+(\d+)$/i, '查看全部 $1 个'],
    [/^(\d+)\s*Open$/i, '$1 个打开'],
    [/^(\d+)\s*Closed$/i, '$1 个已关闭'],
    [/^(\d+)\s*Merged$/i, '$1 个已合并'],
    [/^(\d+)\s*commits?$/i, '$1 次提交'],
    [/^(\d+)\s*files?\s+changed$/i, '$1 个文件变更'],
    [/^(\d+)\s*comments?$/i, '$1 条评论'],
    [/^(\d+)\s*additions?$/i, '新增 $1 行'],
    [/^(\d+)\s*deletions?$/i, '删除 $1 行'],
    [/^Showing\s+([\d,\-\u2013]+)\s+of\s+([\d,]+)$/i, '显示 $1 / 共 $2'],
    [/^([\d,]+)\s+results?$/i, '$1 条结果'],
    [/^(\d+)\s*branches?$/i, '$1 个分支'],
    [/^(\d+)\s*tags?$/i, '$1 个标签'],
    [/^(\d+)\s*releases?$/i, '$1 个发行版'],
    [/^(\d+)\s*packages?$/i, '$1 个软件包'],
    [/^(\d+)\s*contributors?$/i, '$1 位贡献者'],
    [/^(\d+)\s*stars?$/i, '$1 个星标'],
    [/^(\d+)\s*forks?$/i, '$1 次复刻'],
    [/^(\d+)\s+watching$/i, '$1 人关注'],
    [/^(\d+)\s*repositories?$/i, '$1 个仓库'],
    [/^(\d+)\s*issues?$/i, '$1 个议题'],
    [/^(\d+)\s*pull requests?$/i, '$1 个拉取请求'],
    [/^(\d+)\s*minutes? read$/i, '阅读需 $1 分钟'],
    [/^Read\s*[·\u2022\u00B7]\s*Est\.?\s*(\d+)\s*m$/i, '阅读 · 约 $1 分钟'],
    [/^(\d+)\s*\/\s*(\d+)\s+complete$/i, '已完成 $1 / $2'],
    [/^(\d+)\s*of\s+(\d+)$/i, '$1 / $2'],
    [/^Page\s+(\d+)$/i, '第 $1 页'],
    [/^(\d+)\s*checks?\s+passed$/i, '$1 项检查通过'],
    [/^(\d+)\s*checks?\s+failed$/i, '$1 项检查失败'],
    [/^Prepare\s+(\w+)$/i, '准备 $1'],
    [/^(\d+)\s+seconds?$/i, '$1 秒'],
    [/^Loading\s+(.+?)\.{0,3}$/i, '正在加载$1…'],
    [/^Add\s+(.+?)\s+to\s+(.+)$/i, '将「$1」添加到「$2」'],
    [/^Create\s+(.+)$/i, '创建「$1」'],
    [/^Edit\s+(.+)$/i, '编辑「$1」'],
    [/^Delete\s+(.+)$/i, '删除「$1」'],
    [/^Remove\s+(.+)$/i, '移除「$1」'],
    [/^View\s+(.+)$/i, '查看「$1」'],
    [/^Show\s+(.+)$/i, '显示「$1」'],
    [/^Hide\s+(.+)$/i, '隐藏「$1」']
  ];

var GH_GLOSSARY = {
    'repository': '仓库', 'repo': '仓库', 'issue': '议题', 'pull request': '拉取请求',
    'commit': '提交', 'branch': '分支', 'merge': '合并', 'rebase': '变基', 'squash': '压缩',
    'fork': '复刻', 'clone': '克隆', 'star': '星标', 'watch': '关注',
    'release': '发行版', 'tag': '标签', 'label': '标签', 'milestone': '里程碑',
    'merge conflict': '合并冲突', 'conflict': '冲突', 'revert': '还原', 'cherry-pick': '拣选',
    'stash': '暂存', 'diff': '差异', 'patch': '补丁', 'blame': '追溯',
    'workflow': '工作流', 'action': '操作', 'runner': '运行器', 'artifact': '构建产物',
    'dependency': '依赖', 'dependencies': '依赖项', 'package': '软件包', 'license': '许可证',
    'contributor': '贡献者', 'maintainer': '维护者', 'reviewer': '评审者', 'assignee': '指派对象',
    'upstream': '上游', 'downstream': '下游', 'origin': '源', 'remote': '远程',
    'deploy': '部署', 'deployment': '部署', 'environment': '环境', 'secret': '密钥',
    'token': '令牌', 'access token': '访问令牌', 'scope': '权限范围', 'permission': '权限',
    'webhook': '网络钩子', 'gist': '代码片段', 'codespace': '代码空间',
    'security advisory': '安全公告', 'vulnerability': '漏洞', 'CVE': 'CVE',
    'sponsor': '赞助', 'discussion': '讨论', 'wiki': '维基', 'gist': '代码片段',
    'deprecate': '弃用', 'deprecated': '已弃用', 'legacy': '旧版', 'preview': '预览',
    'draft': '草稿', 'template': '模板', 'changelog': '更新日志',
    'README': '自述文件', 'CI/CD': '持续集成/持续部署', 'CI': '持续集成',
    'Free': '免费', 'Pro': '专业版', 'Team': '团队版', 'Enterprise': '企业版',
    'Billing': '账单', 'Trial': '试用', 'Upgrade': '升级', 'Downgrade': '降级'
  };

  var PACKS = {
    github: {
      name: 'GitHub',
      exact: GH_EXACT,
      patterns: GH_PATTERNS,
      glossary: GH_GLOSSARY
    }
  };

  /* ================= 查表 ================= */

  function lookupExact(table, core) {
    if (Object.prototype.hasOwnProperty.call(table, core)) return table[core];
    if (core.length > 3) {
      var lower = core.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(table, lower)) return table[lower];
    }
    return null;
  }

  /* 术语表按词替换（长词优先），供模板捕获组二次翻译用 */
  var glossaryKeysCache = new Map();

  function sortedGlossaryKeys(pack) {
    var g = pack && pack.glossary;
    if (!g) return null;
    if (!glossaryKeysCache.has(g)) {
      var keys = Object.keys(g).filter(function (k) {
        return Object.prototype.hasOwnProperty.call(g, k);
      }).sort(function (a, b) { return b.length - a.length; });
      glossaryKeysCache.set(g, keys);
    }
    return glossaryKeysCache.get(g);
  }

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * 尽力把一段短文本翻成中文（不交给 AI）。
   * 命中词典整条 → 返回译文；否则用术语表逐词替换；
   * 替换后仍残留英文单词 → 返回 null（调用方应放弃快路径，交给 AI）。
   */
  function translateSoft(s, pack) {
    if (!s || !s.trim()) return null;

    var t = lookupExact(COMMON, s);
    if (!t && pack && pack.exact) t = lookupExact(pack.exact, s);
    if (t) return t;

    /* 尾随冒号 / 省略号 */
    var trail = s.match(/^([\s\S]*?)([:\uFF1A]|\.{2,3}|\u2026)$/);
    if (trail) {
      var inner = translateSoft(trail[1], pack);
      if (inner) {
        var mark = trail[2];
        if (mark === ':') mark = '\uFF1A';
        else if (mark === '...') mark = '\u2026';
        return inner + mark;
      }
    }

    var keys = sortedGlossaryKeys(pack);
    if (!keys) return null;
    var g = pack.glossary;

    var out = s;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var re = new RegExp('(^|[^A-Za-z])(' + escapeRe(k) + ')(?=[^A-Za-z]|$)', 'gi');
      out = out.replace(re, function (m, pre) {
        return pre + g[k];
      });
    }
    /* 一个中文都没替换上 → 放弃；仍残留英文单词 → 也放弃（交给 AI） */
    if (!/[\u4e00-\u9fff]/.test(out)) return null;
    if (/[A-Za-z]{2,}/.test(out.replace(/CI\/CD|CVE|README|Copilot/g, ''))) return null;
    return out;
  }

  /* 模板里的 $1/$2 用「翻译过的捕获组」展开。
     纯数字/符号捕获原样保留；含字母但翻不干净的 → 整句交给 AI */
  function expandTemplate(tpl, match, pack) {
    var hadNull = false;
    var out = tpl.replace(/\$(\d)/g, function (_, d) {
      var v = match[Number(d)];
      if (v == null) return '';
      var str = String(v);
      if (!/[A-Za-z]/.test(str)) return str; /* 没有字母，无需翻译 */
      var tv = translateSoft(str, pack);
      if (tv == null) { hadNull = true; return str; }
      return tv;
    });
    if (hadNull) return null; /* 有捕获翻不干净 → 整句交给 AI */
    return out;
  }

  /**
   * 翻译一段界面文字。
   * @param {string} input 原始文本
   * @param {object|null} pack 站点增强包（可为 null）
   * @returns {string|null} 译文；命中不了返回 null，交给 AI 或保留原文
   */
  function translateUI(input, pack) {
    if (!input || typeof input !== 'string') return null;

    var lead = (input.match(/^\s*/) || [''])[0];
    var tail = (input.match(/\s*$/) || [''])[0];
    var core = input.slice(lead.length, input.length - tail.length);
    if (!core) return null;

    /* 过长的不是界面文案，交给 AI */
    if (core.length > 96) return null;

    /* 已经是中文，不用翻 */
    if (/[\u4e00-\u9fff]/.test(core)) return null;

    /* 1) 相对时间（跨站通用） */
    var t = translateRelativeTime(core);
    if (t) return lead + t + tail;

    /* 2) 通用界面词 */
    var c = lookupExact(COMMON, core);
    if (c) return lead + c + tail;

    /* 3) 站点专用词 */
    if (pack && pack.exact) {
      var p = lookupExact(pack.exact, core);
      if (p) return lead + p + tail;
    }

    /* 4) 去掉尾随的冒号 / 省略号再试 */
    var trail = core.match(/^([\s\S]*?)([:\uFF1A]|\.{2,3}|\u2026)$/);
    if (trail) {
      var inner = trail[1];
      var hit = lookupExact(COMMON, inner);
      if (!hit && pack && pack.exact) hit = lookupExact(pack.exact, inner);
      if (hit) {
        var mark = trail[2];
        if (mark === ':') mark = '\uFF1A';
        else if (mark === '...') mark = '\u2026';
        return lead + hit + mark + tail;
      }
    }

    /* 5) 站点模板（含数字/变量的文案）。捕获组也会被翻译；
          翻不干净的整句放弃快路径，交给 AI 出更自然的译文 */
    if (pack && pack.patterns) {
      for (var i = 0; i < pack.patterns.length; i++) {
        var re = pack.patterns[i][0];
        var m = core.match(re);
        if (!m) continue;
        var expanded = expandTemplate(pack.patterns[i][1], m, pack);
        if (expanded != null) return lead + expanded + tail;
        return null;
      }
    }

    return null;
  }

  /* 术语表转成可喂给 AI 的字符串 */
  function glossaryString(pack) {
    if (!pack || !pack.glossary) return '';
    var out = [];
    var g = pack.glossary;
    for (var k in g) {
      if (Object.prototype.hasOwnProperty.call(g, k)) out.push(k + '=' + g[k]);
    }
    return out.join('；');
  }

  function getPack(host) {
    var id = CFG.packForHost(host);
    return id ? (PACKS[id] || null) : null;
  }

  root.UT_DICT = {
    COMMON: COMMON,
    PACKS: PACKS,
    getPack: getPack,
    translateUI: translateUI,
    translateRelativeTime: translateRelativeTime,
    glossaryString: glossaryString
  };
})(typeof self !== 'undefined' ? self : globalThis);
