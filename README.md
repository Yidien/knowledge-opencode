# Knowledge+OpenCode

[![Version](https://img.shields.io/badge/version-0.1.0-blue)](https://marketplace.visualstudio.com/items?itemName=knowledge-opencode.knowledge-opencode)
[![VS Code](https://img.shields.io/badge/VS%20Code-1.85%2B-007ACC)](https://code.visualstudio.com/)

**Knowledge+OpenCode** 是一款 VS Code 扩展，将知识库管理、AI 讨论与 OpenCode 项目工作流无缝集成。它帮助你从零散的想法出发，通过 AI 辅助讨论深化理解，并直接生成可执行的 OpenCode 项目。

---

## 功能概览

### 知识库管理
- 在 VS Code 资源管理器中创建、编辑和管理 Markdown 笔记
- 支持文件夹组织、重命名、删除等完整文件操作
- 笔记自动保存，支持大文件（默认 1MB 上限）
- 树状视图清晰展示知识库结构

### AI 讨论
- 内置 AI 聊天面板，支持与笔记内容关联讨论
- 基于笔记内容进行上下文感知的对话
- 支持自定义 AI 模型（默认 `ksyun/deepseek-v4-pro`）
- 可切换多个讨论上下文

### 搜索
- 全文搜索知识库笔记内容
- 集成秘塔 AI 搜索，支持联网检索
- 可选 alphaXiv 学术论文搜索
- 快速定位相关笔记

### OpenCode 集成
- 将笔记一键转换为 OpenCode 项目结构
- 自动生成 `AGENTS.md`、`TASK.md` 等标准文件
- 项目文件链接管理，追踪笔记与代码的关联
- 与 OpenCode HTTP API 服务器通信（默认 `http://localhost:4096`）

### Git 同步
- 内置 Git 变更查看，追踪知识库修改历史
- 支持从 OpenCode 项目同步更新到笔记
- 可配置同步轮询间隔（默认 5000ms）

---

## 安装

### 从 VS Code Marketplace 安装
1. 打开 VS Code
2. 进入扩展视图（`Ctrl+Shift+X`）
3. 搜索 **Knowledge+OpenCode**
4. 点击 **安装**

### 从 VSIX 安装
```bash
# 下载最新 .vsix 文件后，在 VS Code 中执行：
code --install-extension knowledge-opencode-0.1.0.vsix
```

---

## 配置

在 VS Code 设置中搜索 `knowledgeOpencode` 可找到所有配置项：

| 设置项 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| `knowledgeOpencode.knowledgeBaseRoot` | `string` | `""` | 知识库根目录路径 |
| `knowledgeOpencode.opencodeServerUrl` | `string` | `http://localhost:4096` | OpenCode HTTP API 服务器地址 |
| `knowledgeOpencode.metasoApiKey` | `string` | `""` | 秘塔 AI API Key |
| `knowledgeOpencode.alphaxivApiKey` | `string` | `""` | alphaXiv API Key（可选） |
| `knowledgeOpencode.projectRoot` | `string` | `""` | OpenCode 项目创建目录 |
| `knowledgeOpencode.aiModel` | `string` | `ksyun/deepseek-v4-pro` | AI 讨论模型 |
| `knowledgeOpencode.syncInterval` | `number` | `5000` | 同步轮询间隔（毫秒） |
| `knowledgeOpencode.maxNoteSize` | `number` | `1048576` | 笔记文件大小上限（字节） |

---

## 使用指南

### 基本工作流：从想法到代码

1. **新建笔记** — 按下 `Ctrl+Shift+N`，创建一个新笔记记录你的想法
2. **组织知识** — 在知识库树视图中创建文件夹，整理笔记结构
3. **AI 讨论** — 选中一条笔记，按下 `Ctrl+Shift+L` 打开 AI 聊天面板进行深入讨论
4. **搜索扩展** — 使用 `Ctrl+Shift+F` 搜索知识库，或通过秘塔 AI / alphaXiv 联网检索
5. **生成项目** — 当想法成熟后，按下 `Ctrl+Shift+P` 将笔记一键转换为 OpenCode 项目
6. **Git 追踪** — 使用 `Ctrl+Shift+G` 查看知识库变更历史
7. **同步更新** — 在 OpenCode 项目中使用 `Ctrl+Shift+Y` 同步知识库与代码

### 键盘快捷键

| 快捷键 | 命令 |
|--------|------|
| `Ctrl+Alt+N` | 新建笔记 |
| `Ctrl+Alt+P` | 从笔记创建 OpenCode 项目 |
| `Ctrl+Alt+L` | 切换 AI 聊天面板 |
| `Ctrl+Alt+F` | 切换搜索面板 |
| `` Ctrl+Alt+` `` | 切换讨论上下文 |
| `Ctrl+Alt+Y` | 同步 OpenCode 项目 |
| `Ctrl+Alt+G` | 查看 Git 变更 |

---

## 要求

- **VS Code** 1.85.0 或更高版本
- **Node.js** 18.0.0 或更高版本
- **OpenCode CLI**（可选，用于项目集成）

---

## 开发

```bash
# 克隆仓库
git clone https://github.com/yidinghan/knowledge-opencode.git

# 安装依赖
cd knowledge-opencode
npm install

# 编译
npm run compile

# 测试
npm test
```

---

## 许可证

本项目基于 [MIT 许可证](LICENSE) 开源。