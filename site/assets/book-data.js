const ARCHIVE_02 = {
  title: "AI 原生游戏引擎设计",
  subtitle: "从调度、能力边界到可审计智能体",
  englishTitle: "AI Native Game Engine Design",
  author: "叁伍味",
  version: "0.2",
  pages: 156,
  pdf: "archive/v0.2/book.pdf",
  prelim: [
    { title: "封面", page: 1 },
    { title: "关于 v0.2", page: 2 },
    { title: "写在前面", page: 4 },
    { title: "怎样阅读这本书", page: 5 },
    { title: "目录", page: 6 },
  ],
  parts: [
    {
      title: "第一部分 重新定义游戏引擎",
      page: 10,
      chapters: [
        { title: "第一章 商业引擎为什么不可能永远优雅", page: 11 },
        { title: "第二章 引擎维护的四份契约", page: 14 },
        { title: "第三章 五个语义平面与三类边界", page: 17 },
        { title: "第四章 2026：从“AI 插件”到“机器可调用平台”的转折", page: 21 },
        { title: "第五章 架构宪法与反目标", page: 24 },
      ],
    },
    {
      title: "第二部分 运行时：把世界写成显式状态转移",
      page: 27,
      chapters: [
        { title: "第六章 协议化分层与单向依赖", page: 28 },
        { title: "第七章 World 不是场景树", page: 32 },
        { title: "第八章 联邦调度器与多时间域", page: 36 },
        { title: "第九章 从访问声明生成任务图", page: 39 },
        { title: "第十章 确定性、快照与可重放证据", page: 42 },
        { title: "第十一章 资源系统：从文件加载器到内容图", page: 45 },
      ],
    },
    {
      title: "第三部分 能力、事务与工具边界",
      page: 48,
      chapters: [
        { title: "第十二章 Capability 不是一个供 AI 调用的函数", page: 49 },
        { title: "第十三章 Query、Command、Event 与 Stream 不应混成一个总线", page: 53 },
        { title: "第十四章 事务不是一个万能回滚按钮", page: 56 },
        { title: "第十五章 Runtime 与 Editor：语义解耦，部署拓扑可变", page: 59 },
        { title: "第十六章 插件、Package 与能力注册表", page: 62 },
        { title: "第十七章 从人类意图到能力执行的统一路径", page: 65 },
      ],
    },
    {
      title: "第四部分 智能体原生的生产系统",
      page: 67,
      chapters: [
        { title: "第十八章 模型、Agent Harness 与引擎控制面", page: 68 },
        { title: "第十九章 控制面：身份、策略、预算、审批与恢复", page: 71 },
        { title: "第二十章 信任边界、Prompt Injection 与工具风险", page: 74 },
        { title: "第二十一章 长程智能体：状态机、检查点、租约与上下文图", page: 77 },
        { title: "第二十二章 工程上下文图：替代“把整个项目塞进提示词”", page: 80 },
        { title: "第二十三章 MCP、A2A、CLI 与内部协议栈", page: 83 },
        { title: "第二十四章 模型路由：不是所有工作都需要最大模型", page: 86 },
        { title: "第二十五章 从一句意图到可合并变更", page: 89 },
        { title: "第二十六章 观察、评估与测试：智能体必须面对证据", page: 91 },
      ],
    },
    {
      title: "第五部分 游戏世界中的 AI：认知、身体与权威",
      page: 94,
      chapters: [
        { title: "第二十七章 AI NPC 的多时间尺度架构", page: 95 },
        { title: "第二十八章 从模型意图到世界事实的权威流水线", page: 98 },
        { title: "第二十九章 世界模型不是权威世界", page: 101 },
        { title: "第三十章 语音、情绪与身体：双环路角色系统", page: 104 },
        { title: "第三十一章 涌现、叙事与“硬边界、软空间”", page: 107 },
        { title: "第三十二章 延迟、成本、隐私与多人权威", page: 110 },
        { title: "第三十三章 如何评价 AI 角色，而不是只评价对话", page: 113 },
      ],
    },
    {
      title: "第六部分 评测、观察与实现路线",
      page: 115,
      chapters: [
        { title: "第三十四章 Observation Plane：让系统解释因果，而不是生成借口", page: 116 },
        { title: "第三十五章 评测对象是整个系统，不是一张模型榜单", page: 119 },
        { title: "第三十六章 Capability Contract Testing", page: 123 },
        { title: "第三十七章 性能工程：AI 与渲染共享同一台机器", page: 125 },
        { title: "第三十八章 安全、身份与治理", page: 128 },
        { title: "第三十九章 最小可行 AI 原生引擎路线", page: 131 },
        { title: "第四十章 参考实现的工程目录", page: 135 },
        { title: "第四十一章 在 Unity 或 Unreal 上验证，而不是先重写一切", page: 138 },
        { title: "第四十二章 二十四条设计检查", page: 140 },
        { title: "第四十三章 结语：下一代引擎首先是一套共同工作的制度", page: 141 },
      ],
    },
  ],
  appendices: [
    { title: "附录 A Capability Schema 参考", page: 143 },
    { title: "附录 B 启动清单与协议装配示例", page: 145 },
    { title: "附录 C 智能体威胁建模清单", page: 147 },
    { title: "附录 D 术语表", page: 149 },
    { title: "附录 E v0.2 修订对照", page: 151 },
    { title: "附录 F 公开资料与进一步阅读", page: 152 },
    { title: "版本说明", page: 156 },
  ],
};

const WINTER_PART = {
  title: "2026 年末增补：从会操作到会验证",
  page: 157,
  chapters: [
    { title: "阅读地图与修订边界", page: 158 },
    { title: "第四十四章 游戏引擎不再只是编辑器", page: 159 },
    { title: "第四十五章 让一个任务真正活过夜", page: 161 },
    { title: "第四十六章 把仿真写成真正的实验", page: 163 },
    { title: "第四十七章 AI NPC 也需要现实检查", page: 165 },
    { title: "第四十八章 内容生产，需要共享语言", page: 167 },
    { title: "第四十九章 接下来应该先做什么", page: 169 },
    { title: "附录 G 一个最小的仿真实验", page: 171 },
    { title: "附录 H 公开资料与出处", page: 173 },
  ],
};

export const BOOK = {
  ...ARCHIVE_02,
  version: "0.3",
  pages: 174,
  pdf: "book.pdf",
  parts: [...ARCHIVE_02.parts, WINTER_PART],
};

// The physical page numbers of v0.2 are unchanged in the current edition.
// Explicit edition links remain stable even when the newest edition changes.
export const EDITIONS = {
  "0.2": ARCHIVE_02,
  "0.3": BOOK,
};

export const ALL_SECTIONS = [
  ...BOOK.prelim,
  ...BOOK.parts.flatMap((part) => [{ title: part.title, page: part.page, isPart: true }, ...part.chapters]),
  ...BOOK.appendices,
].sort((a, b) => a.page - b.page);
