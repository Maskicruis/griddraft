# GridDraft

GridDraft 是一款独立的施工进度网络图工具。桌面端和 CLI 从同一份工序与依赖数据计算关键线路，并生成双代号时标网络图、双代号结构图和事件数据。

[下载最新版](https://github.com/Maskicruis/griddraft/releases/latest) · [查看示例时标图](https://github.com/Maskicruis/griddraft/releases/latest/download/GridDraft-Time-Scaled-Example.svg) · [维护与发布](docs/releases.md)

## 工作面总览与网络校核 · V0.6.5

下载 [Windows 完整包](https://github.com/Maskicruis/griddraft/releases/download/v0.6.5/GridDraft-All-in-One-0.6.5-windows-x64.zip)，解压后双击 `GridDraft项目/GridDraft.exe`，打开工程后按 **F8** 展开画布，按 **F6** 进入只读演示。也可以直接下载下面的 HTML，用浏览器离线打开。

1. **看全场。** 打开 [27 台风机总览](https://github.com/Maskicruis/griddraft/releases/download/v0.6.5/GridDraft-Presentation-Windfarm.html)，工作面按专业独立编号。第一面风机 WT01–WT09 的「模板安装与钢筋绑扎」只列一次，标注单台 5 天。
2. **看单机。** 点击「工作面1 · 风机工程」进入 WT01，可在同一道工序切换至 WT09。24 道工序按 7 个阶段分行展示，每行沿用上一行的末尾事件编号。选「工期待填」检查缺项。按 **0** 看全图，按 **1** 回到阅读大小，按 **2** 进入大字模式。
3. **看关键线路。** 打开独立的 [34 天算例](https://github.com/Maskicruis/griddraft/releases/download/v0.6.5/GridDraft-Presentation-Critical.html)，筛选「关键工作」，用 **← / →** 逐项讲解。选中工作后，可通过「紧前 / 紧后」沿箭线跳转。34 天只适用于此算例，27 台风机示例仍有工期待填。
4. **核实逻辑。** 打开 [14 天校核报告](https://github.com/Maskicruis/griddraft/releases/download/v0.6.5/GridDraft-Engineering-Reference.html)，对照第 7 天 C 与 E 的汇合条件，再沿 C → G → J 查看关键线路。

![工作面总览按专业显示施工范围、工序数和缺项](docs/reading-faces.png)

![双代号时标图中的 34 天独立算例，红色粗线表示关键工作](docs/reading-time.png)

![WT01 的 24 道工序按屏幕宽度分行，每道工序的名称在箭线上方，工期在下方](docs/reading-wind.png)

[阅读与演示操作指南](docs/reading.md) · [关键线路演示截图](docs/reading-critical.png)

## 工作面与资源边界（V0.6.0）

顶部“工作面比选”加入候选数量、共享人员与机械、材料初始量及到货批次、每道工序需求、转场、费用及工期上限。比较2/3等数量，查看受限工期、费用、资源峰值、分面排程和等待原因。结果不自动覆盖源技术网络；可保存约束到网络JSON并导出完整方案JSON。点击“27台演示”直接测试站、线、路共同参与的示例。

“工期TXT”提供本地文本文件、来源条目预览和重新读取。已手改的项目工期保留；未找到来源的默认值保持待填。升压站参考表可导出所有191条记录，按部位分开，不能把汇总或同名垫层混成统一工期。原编号映射缺口仍按升压站基准规则处理。

计划智能体可读取边界、查询默认工期、更新草稿并调用相同本地排程器。推荐范围是当前候选及已搜索策略，标记 `best-found`；未知费用不当作0，缺少必要条件时明确提示。[完整操作、算法及TXT格式](docs/resource-planning.md)

## 工程网络图校核

本轮参照现行 GB/T 13400.2—2009 的标准体系、JGJ/T 121—2015 和高校实际工程网络图教材，改进双代号出图。编号事件采用白底圆圈，普通工作细黑线、关键工作粗红线，工作名称在箭线上方、工期在下方；时标图增加上下时间标尺。结构图也加入完整名称换行与避让。安全收缩冗余虚工作中间事件，保留必要虚工作与里程碑；自由时差按当前双代号事件计算，与波形一致。

桌面左侧「工程校核算例」打开 9 项工作、14 天的教学案例，关键线路 C → G → J。点「网络校核」查看 11 项逻辑与计算检查、5 项时标图检查。未填完工期的初稿有 8 项结构检查与 4 项图面检查。程序校核不代替整部标准符合性鉴定和现场技术审核。

读图布局参考斑马进度的[调图教程](https://bbs.zpert.com/t/topic/2869)与[智能调图](https://bbs.zpert.com/t/topic/16381)。多专业按单位工程分行，滚动时保留时标或分区名。排图后检查箭线、文字和事件圆，必要时移动标注并重试间距。

[规则、依据与实现边界](docs/engineering-network-rules.md) · [离线参考样图 HTML](https://github.com/Maskicruis/griddraft/releases/latest/download/GridDraft-Engineering-Reference.html) · [14天时标 SVG](https://github.com/Maskicruis/griddraft/releases/latest/download/GridDraft-Engineering-Time.svg)。算例是计算校核资料，不能代替扶余项目计划或升压站基准表。

## 桌面版

解压完整项目ZIP并打开 `GridDraft项目/GridDraft.exe`；单独下载桌面EXE也可首次创建完整项目目录。可直接对话创建网络，或从顶部「项目基本信息」填写资料。已有图文件可直接打开，左侧保留扶余演示入口。双代号图中的圆圈为编号事件，箭线为有工期的工作，红色为关键线路，虚线为虚工作，橙色为时滞。横轴按 D0 起算，工作实线的水平投影表示持续时间，波形表示从工作完成到箭头所指事件发生的间隔。点击圆圈可查询事件最早、最迟时间，点击工作名称可编辑。图纸可用滚轮缩放，拖动空白处平移。

## 从项目概况开始

1. 在「项目信息 → 生成网络」中粘贴文字描述、CSV 或从 Excel 复制的表格，也可导入 TXT、Markdown、CSV、TSV、项目 JSON。表格可用「类型、数量、长度km」列，也可使用两列参数表或一行宽表。简单 JSON 支持 `turbineCount`、`substationCount`、`collectorLengthKm` 等字段。示例输入见 `examples/project-brief.json` 与 `examples/project-info.csv`。
2. 检查识别后的工程数量、编号前缀、线路长度、基础型式及集电线路型式。数量有冲突或使用模糊范围时需要补充确切值。只有线路长度而没有回路数量时，先按一个总体模块建立，后续调整划分。
3. 在同一窗口分别调整风机、升压站、集电线路和道路模块的名称、工期、紧前工序，并预览该模块的双代号网络。保存「信息与模板」后可在下一项目中导入复用。
4. 可在新建项目时指定各专业的工作面数。打开含重复单位工程的网络会先看到「工作面总览」。点击一行查看共用工序，切换具体机号即可逐台核对。选「跨专业衔接」检查受电、并网等控制条件。

### 工作面合并与逐台查看

有相同 `unit` / `unitType` 元数据的工序构成一个单位工程模块。至少两个单位工程的工序编号后缀、名称（忽略单位工程编号前缀）、类型、工期及工期来源、内部连接与时滞、对外端点和衔接条件均相同，才归入同一重复组。画布位置不影响判断。修改某台风机的工期、连接或特殊工序后，该实例会自动分组显示。没有单位工程标记的普通图保留全部节点，不凭相似名称猜测重复关系。

「工作面1 · 风机工程」「工作面1 · 升压站工程」各自编号。27 台示例默认分成 3 面，每面 9 台。项目基本信息中的 `units[].faceCount` 可调整这个数量。图文件中的 `workFaces` 可记录具体分组，例如 `{"WT01":1,"WT02":2}`。在当前网络完成工作面比选后，选「查看排程 → 将此分组用于工作面总览」可采用方案的实际成员，支持撤销和保存。每道工序可展开查看各台的日期和等待原因。

全项目双代号图默认合并相同工序。27 台示例从 699 道实工作合并显示为 123 道。合并图的事件号仅供当前视图使用，原始工期、逐台关系和里程碑完整保留。点「逐台展开」可核对全场编号。工作表和事件 JSON 使用完整数据。CLI 的 `summary --format json` 输出 `faces` 工作面目录与分段映射，`summary --relations` 导出跨专业衔接图，`network --view logic --fold` 导出工作面合并 SVG。

默认库按施工工序分解表收录 92 项工序，其中 80 项有工期，12 项保留待填写。缺少工期时可查看工作面总览和双代号结构初稿，补齐后再计算工期、时差与关键线路。初稿按单位工程并行、道路共同前置、全场受电条件汇合生成。资源、线路分段及分批并网安排需要按设计和施工组织补充。线路总长仅作项目资料。再次生成会建立新的初稿，细化结果可先另存为图文件。

模块按场地准备、基础、安装、电气与调试等常见工作组织。工程实际工序和条件需要逐项核实。[美国能源部风电建设工作介绍](https://www.energy.gov/cmei/systems/windexchange/large-community-wind-handbook)

## Excel计划导入（V0.5.2）

在左侧或项目概况窗口点击「导入 Excel 计划」，选择 `.xlsx`。软件在后台读取全部记录，支持选择工作表和字段映射，自动保存最近一次读取的资料，重启后可恢复。工作簿最多16 MiB、12张工作表，每张最多1000条导入记录。旧 `.xls` 请先另存为 `.xlsx`。

生成网络最少需要「工作编号、工作名称、工期」；支持「前置工作、后置工作、计划开始、计划完成、行类型、父工作编号」。工作编号采用原软件编号，不用Excel行号代替。汇总行通过“行类型=汇总”或父工作编号识别，不计入具体工序计算。示例见 `examples/excel-plan.xlsx`。

读取与网络校验分别显示：缺少编号、引用不存在、重复编号、循环、截断文本、SS/FF/SF或负时滞均保留原文并提示，停止生成错误的计算图。当前支持FS和非负整数或0.5天倍数的时滞，如 `20FS+2工日`。前置和后置中的同一关系合并，不重复连接；同一关系时滞冲突会提示核对。公式使用文件中保存的结果，不运行Excel宏或外部链接。

成功生成后的图文件保留原始行、字段映射和计划日期，可继续编辑、保存。原日期是参考基准；计算图仍按逻辑日及依赖推算，未导入原软件工作日历。未通过校验的资料可查看、保存为来源JSON，补齐原表后重新读取。升压站 `00126.xlsx` 的具体处理要求见[基准说明](docs/substation-baseline.md)。

## 时标图智能适配与流动箭线

时标图保持等比例时间轴，按并行工作、时间跨度和当前窗口选择间距。工序名默认 20 px，工期 17 px，长名称自动换行，邻近事件错层。编辑器打开双代号图时至少以 100% 显示，允许平移和滚动。「全图缩略」看全貌，「阅读大小」恢复可读比例。长串行结构图可以分行，带有分支的网络和时标图保持连续。

时标图、结构图和跨专业衔接图支持「流动箭线」开关，沿依赖方向循环，遵循系统减少动态效果设置。动画不改变源工序、时间参数和关键线路，也不表示现场实际施工状态。导出SVG与事件JSON保持静态、可复核。交互效果参考[Archify 3.3.0](https://github.com/tt-a1i/archify/tree/v3.3.0)的连接流动和暂停原则，使用GridDraft自身的SVG实现。

- 「双代号结构」按逻辑层级布局，便于检查依赖、汇合和虚工作。箭长随布局变化。
- 「工作表」按双代号列出工期、最早开始（ES）、最早完成（EF）、最迟开始（LS）、最迟完成（LF）、总时差（TF）和自由时差（FF）。点击工作名称可改名称、工期等字段。FF 按当前双代号箭头事件计算；源单代号工序 FF 另存为 `sourceFreeFloat`，存在差异时在属性栏解释。
- 「流程编辑」用于录入工序、修改连接与时滞、拖动节点。新建或打开 JSON 后，从「＋节点」添加工作并填写工期，再通过「连接节点」设置前置和后续工作。完成录入后，切回「双代号时标」查看计算结果。
- 「导出 SVG」保存当前制图视图。「事件 JSON」保存双代号数据，包含事件、起止代号、箭线类型、时差与关键工作标识。「保存」保存可继续编辑的源计划。

源网络计算支持无环的完成到开始关系（FS）、非负整数或0.5天倍数的时滞，以及零工期里程碑。事件编号随网络重新生成，跨系统关联使用原始 `activityId`。源图CPM工期由技术逻辑推算；V0.6.0另在“工作面比选”中计算共享人员机械、供料及费用边界后的排程。天气、实测进度及工作日历尚未自动参与。包含反馈环或缺少工期的源图可在「流程编辑」中修改。扶余示例的 34 天是演示计算值。

## 计划智能体与设置

1. 在「设置 → 模型配置」选择 DeepSeek 官方 API 或 OpenAI 兼容 API，填写 API 地址、服务商的完整模型 ID 和密钥。官方模式默认 `https://api.deepseek.com/anthropic`。以 SiliconFlow 为例，兼容模式填写 `https://api.siliconflow.cn/v1` 及该平台提供的模型 ID。选择支持工具调用的模型。
2. 点击「测试连接」，成功后保存。密钥通过系统安全存储加密，适用于同一用户继续使用。更换服务地址后填写对应的密钥。
3. 打开「计划智能体」。可输入「在道路后插入质量验收，接回原后续工序」，继续说「把刚新增的那道改为 3 天，改名为道路验收」。同一会话会保留前文和工具结果，修改持续累积在一份草稿中。智能体还会结合当前视图和选中对象理解后续请求。
4. 默认自动应用校验通过的图与资源约束修改，支持撤销；取消「自动应用」可先预览、再应用整份草稿。新增、删除、连接、断开、修改名称、工期、时滞和节点位置均通过同一图文件校验。计算问题会显示在草稿上。手动编辑正式图后，旧草稿会被判定过期。
5. 可通过对话导入项目/网络/Excel/资源JSON/工期TXT，检查Excel字段并生成网络，修改默认工期及恢复备份，设置资源并比选工作面，切换视图、定位、排版、保存、导出SVG、事件及比选JSON。项目文件夹内已列出的文件可直接引用；其他文件由本地选择器选择。API密钥在本地设置中输入。
6. 从「设置 → 软件更新」检查并下载完整项目ZIP，保存工作后点击「安装并重启」。附件会同步维护，用户修改的TXT和配置保留。仅在新版窗口就绪后关闭旧窗口，启动未确认则恢复旧入口。「第三方插件」保留后续扩展入口。

推荐下载 **GridDraft-All-in-One-0.6.5-windows-x64.zip**，完整解压后双击 `GridDraft项目/GridDraft.exe`。压缩包包含桌面程序、工期 TXT、配置、示例、说明、命令行工具与 Node.js 运行时。命令行入口为 `工具/命令行/griddraft.cmd`。模型 API 密钥由用户自行配置。Project ZIP 用于较小的桌面目录包及程序内更新。单个桌面 EXE 首次启动也可创建桌面目录。详见[项目安装与对话操作](docs/project-installation.md)。

可以向计划智能体发送「打开网络图演示」「恢复阅读大小」或「导出离线演示 HTML，文件名为进度汇报」。分享单个单位工程时，请先切到该单位再进入演示。

桌面端嵌入 DeepSeek Harness 的官方代理循环和模型适配器，提供整图创建、结构编辑、分页查询、草稿撤销、试算和界面操作工具。查询覆盖当前整图，按需分页读取。同一软件进程中的会话会持续保留，点击「新对话」可重新开始。复杂图可以分轮构建和修改。运行时会向所配置的模型服务发送会话和相关计划数据。[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.2.2-rc.3)

## 命令行

Windows CLI ZIP 解压后运行 griddraft.cmd，无需另装 Node.js。跨平台可从源码运行 node bin/griddraft.cjs 或用 npm link 将命令加入 PATH。

```powershell
.\griddraft.cmd validate .\examples\fuyu-demo.json
.\griddraft.cmd project .\examples\project-brief.json --out initial-network.json
.\griddraft.cmd project .\examples\project-info.csv --format svg --view logic --out initial-network.svg
.\griddraft.cmd project .\examples\project-brief.json --format html --out project.html
.\griddraft.cmd network .\examples\fuyu-demo.json --format html --out critical.html
.\griddraft.cmd network initial-network.json --unit WT01 --view logic --out wind-unit.svg
.\griddraft.cmd summary initial-network.json --out module-summary.svg
.\griddraft.cmd summary initial-network.json --format json --out module-summary.json
.\griddraft.cmd import .\examples\excel-plan.xlsx --format report --out import-report.json
.\griddraft.cmd import .\examples\excel-plan.xlsx --format graph --out imported-network.json
.\griddraft.cmd network .\examples\fuyu-demo.json --view time --out network-time.svg
.\griddraft.cmd network .\examples\fuyu-demo.json --view logic --out network-logic.svg
.\griddraft.cmd network .\examples\fuyu-demo.json --format json --out events.json
.\griddraft.cmd cpm .\examples\fuyu-demo.json
.\griddraft.cmd audit .\examples\engineering-reference.json --out checks.json
.\griddraft.cmd plan .\examples\workfaces-demo.json --constraints .\examples\workfaces-constraints.json --out comparison.json
.\griddraft.cmd duration-catalog .\00126.xlsx --out 工期默认值.txt
.\griddraft.cmd project .\项目概况.txt --defaults .\工期默认值.txt --out project.json
.\griddraft.cmd batch .\plans --out .\output --format network --view time
```

- 输入可用单个连字符读取标准输入。未指定 --out 时，结果输出到 stdout。错误以 JSON 写入 stderr。
- 批处理逐个处理输入目录顶层 JSON 文件，保留成功结果，并输出逐文件 JSON 清单。目录中可有校验失败的输入。退出码 0 表示全部成功，1 表示处理失败，2 表示用法错误，3 表示批次内有文件失败。
- edit 接收一组 JSON 操作，例如 [{"op":"put-edge","edge":{"id":"new-edge","from":"RD","to":"CL-C","lag":1}}]，并在校验通过后输出新图。支持 set-title、put-node、put-edge、remove-node、remove-edge。删除节点时一并删除关联线。可先生成新文件，再比对或替换原图。
- 图文件契约在 schema/graph-v1.schema.json。节点及连线 ID 唯一、端点存在、工期和坐标合法等会在引擎中交叉校验。layout 写回节点位置和折线路由。GUI 中手动移动会重画相关连线，重新执行自动排版可重新路由。

外部智能体可以生成源工序数据，调用 `validate`、`edit`、`network` 和 `batch`，并通过 JSON 读取计算结果。命令行可由脚本、其他编程语言和 CI 调用。
`import` 默认输出包含原始记录和校验项的报告；可用 `--sheet` 选择工作表。仅在校验通过时 `--format graph` 输出计算图，否则返回明确错误。

## 参考项目

对照 [vue3-gantt](https://github.com/lee576/vue3-gantt/tree/ea00cb9fd2509a0c5e2620276ce2fc8ca4d68c55) 的任务与视图分层、共享行索引、独立的连线路径以及拖动后失败回滚。GridDraft 对时间轴的名称和条形使用同一个行容器，对画布拖动只提交最后一次坐标变化。在大规模甘特图中，参考项目的共享虚拟窗口可用于后续按需渲染行。当前时间轴基于 GridDraft 的逻辑工期和工序主键。

[源码对标与实现取舍](docs/vue3-gantt-reference.md)

[双代号时标网络计划教学资料](https://study.hip.edu.cn/static/upload_img/admin/ico/20250725/474f0905dfb282ec67986e275ab82827.pdf)

## 开发与构建

需要 Node.js 24.9 或以上。执行 npm ci、npm test 和 npm start。Windows 便携版用 npm run build:desktop 构建。引擎接口可直接通过 require('./src/engine.cjs') 调用。示例只是用于验证图编辑与计算的演示数据。

V0.6.3增加中车元素图标、七列EPC进度计划Excel导出，以及依据全流程表的92项默认工序与工期。12项未填工期保留为空，支持0.5天。使用见 [Excel导出及默认数据](docs/excel-schedule-export.md)。
