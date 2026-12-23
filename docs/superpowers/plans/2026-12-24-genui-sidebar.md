# GenUI sidebar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 手动在右侧打开原 GenUI 会话面板。

**Architecture:** 一个无构建步骤的 Cordis bundle；按上游注册状态启停接管。稳定 Portal 与标签生命周期分离。

**Tech Stack:** DSH Web、JS、共享 React 19 / react-dom、node:test。

**Spec:** [设计](../specs/2026-12-24-genui-sidebar-design.md)

## Global Constraints
- DSH 0.3.0-rc.1，GenUI 0.21.0；不用私有模块或额外运行时，不修改上游。
- 手动打开；只替换 genui-panel；不自动提交。

## Review Focus
- 依赖迟到或被停用：入口同步。
- 其他覆盖者：不抢占。
- 关闭重开：内容不丢。
- 同时打开不同会话：动作和目标隔离。
- 空面板和多个分栏：有说明，单实例。

---

### Task 1: 接管及保活
**Files:** 创建 `client.js`、`test/sidebar.test.js`。
**Interfaces:** `factory(require)` 返回 `{ inject, apply(ctx) }`；`apply` 以 DSH effect 持有注册与释放函数。
- [x] 使用 node:test 通过捕获模块工厂测试 `assert.equal(activeDock.id, "genui-panel")`、`assert.equal(activeDock.priority, -1)`、`assert.equal(tab.keepMounted, true)`；覆盖迟到、停用、竞争、释放与重入。
- [x] `node --test` 确认缺失实现时失败。
- [x] 实现注册协调、按 sessionId 转发注入、稳定容器的挂载与释放；测试同一会话重开 `assert.equal(reopened, original)`、跨会话 `assert.notEqual(a,b)`、多分栏仅一个目标。
- [x] `node --test` 全部通过。

### Task 2: 交付和验证
**Files:** 创建 `package.json`、`index.js`、`cordis.patch.yml`、`locale/{en,zh}.json`、`icon.svg`、`README.md`、`test/package.test.js`。
**Interfaces:** `@local/dsh-genui-sidebar` 客户端模块与清单同名，Host `apply()` 无操作。
- [x] 测试 `assert.equal(manifest.name, module.id)`、资源存在、中英文字典键一致；`node --test` 确认失败。
- [x] 补全 bundle，原生 guide 入口、空状态和图标。
- [x] `node --check client.js`、`node --check index.js` 和 `node --test` 应通过，复核文件与评审。
- [x] plugin_manager 本地安装，检查 application 和警告。在现有 Web 核验手动入口、空态、原位置、重开和内联渲染；明确未验证项。

## 验收记录

- 本地链接已安装启用，Web 实测入口在「+ → 更多 → GenUI」。空态和有内容会话均已查看。
- 追加需求：面板展开时填满标签。原尺寸 373×407（标签区 455×872）；修复后在 500×872 和 607×872 标签区内均等宽等高，正文独立滚动。
- 独立评审后补测多容器释放。6 项测试通过。关闭重开覆盖容器所有权测试，未在用户已有内容的真实标签上执行关闭；未完整验证内联、表单回传与多主题。
