# magpie-tokenhub-personal

[magpie](https://github.com/yetone/magpie) 插件：为腾讯云大模型服务平台 **TokenHub 个人版 Token Plan**（同时支持 **通用 Token Plan** 与 **Hy Token Plan**）接入实时额度监控、自动获取共享 API Key，以及动态模型与能力标签同步。

> **为什么需要这个插件？**
> magpie 内置的 `tencent-cloud` preset 目前只对接了企业版接口（`DescribeTokenPlanList`）与静态 `models.dev` 目录，个人版账号会报 `no Token Plan Enterprise`。本插件直接对接腾讯云官方个人版管控面 API，补齐**个人版双套餐额度**与**实时模型/规格发现**。

## 特性

- **双套餐额度聚合**（`DescribeTokenPlanPersonalPackage`）：
  - 同时查询 **通用 Token Plan**（`personal`）与 **Hy Token Plan**（`personal-hunyuan`），自动跳过未购买系列；
  - 按当前周期展示积分、使用百分比和套餐档位，区分已用尽、已过期和未来 24 小时内重置或到期；
  - 两个套餐都可用时，为共有模型提示本周期预计优先抵扣的套餐。时间相同或无法判断时只展示[官方抵扣规则](https://cloud.tencent.com/document/product/1823/133811)，实际扣费由腾讯云决定；
  - 单侧查询失败不丢另一侧数据，有可用套餐时将已用尽的套餐标为 `aside`。已销毁、已停止、隔离等[非生效状态](https://cloud.tencent.com/document/product/1823/140967)只显示状态，不将历史积分计作余额。
- **动态模型发现与能力补全**（`DescribeTokenPlanPersonalModelList` + `DescribeModelList`）：
  - 自动模式查询已开通的套餐（包含本周期已用尽的套餐），模型名后标注来源，例如 `Hy4 · 通用版/Hy 版`。展示归属不表示还有剩余额度，也不改变请求 ID；
  - 只展示套餐接口返回的模型，按 ID 去重，过滤已公告下线的旧 ID 及 `discontinued` / `offline` / `pre-offline` 状态。成功返回空列表时不恢复旧模型；
  - 识别图片理解、深度思考和工具调用标签，保留用户的 `options` / `variants`。规格缺失时依次使用套餐规格、宿主传入的历史规格、内置规格和通用默认值。
- **免手动复制共享 API Key**：
  - 登录时填入腾讯云 CAM `SecretId` / `SecretKey`，若共享 API Key（`sk-tp-…`）留空，插件自动调用 `DescribeTokenPlanPersonalApiKey` + `DescribeTokenPlanPersonalApiKeySecret` 拉取明文并存入 magpie；
  - 支持中国站（`cn` · `ap-guangzhou` → `https://tokenhub.tencentmaas.com/plan/v3`）与国际站（`intl` · `ap-singapore` → `https://tokenhub-intl.tencentmaas.com/plan/v3`）。
- **零外部依赖**：纯 ESM + Node/Bun 内置 `node:crypto` 实现 `TC3-HMAC-SHA256` 签名，不依赖全局安装 `thcli`。

## v0.2.0 变更

- 仅配置 API Key 时使用静态列表（新增 Hy4 Flash、GLM-5.4、MiniMax-M4 等），不查询套餐权益。Hy4 和 Hy4 Flash 默认上下文为 1,024,000，最大输出为 64,000；在线规格优先。
- 配置 CAM 后，新型号随[个人版套餐](https://cloud.tencent.com/document/product/1823/130060)接口自动发现，无需修改静态列表。公测不等于套餐可用。规格目录后续分页失败时，保留成功页面的数据。
- 移除 [Hy4 Preview](https://cloud.tencent.com/announce/detail/2559)；[Hy3](https://cloud.tencent.com/announce/detail/2602) 不再默认推荐，动态列表自北京时间 2026-12-30 00:00 起过滤该 ID。不会替用户修改既有模型配置。
- 新增模型套餐归属、双套餐共有模型抵扣提示和临近重置/到期提醒。

## 安装与使用

### 从 GitHub 安装

```sh
magpie plugin add github:Lqg97/magpie-tokenhub-personal
```

### 或本地安装

```sh
git clone https://github.com/Lqg97/magpie-tokenhub-personal.git
magpie plugin add ./magpie-tokenhub-personal
```

### 登录配置

```sh
magpie plugin login tencent-token-plan
```

浏览器会打开本机 `127.0.0.1` 临时配置页（10 分钟有效，提交后自动关闭）：

1. 选择站点（**中国站** / **国际站**）与套餐范围（默认 **自动识别通用版 + Hy 版**）；
2. 填入腾讯云 CAM 的 **SecretId** 与 **SecretKey**（用于校验与查询套餐额度、动态模型列表）；
3. **共享 API Key (`sk-tp-…`)** 可留空（自动通过云 API 拉取）或手动粘贴；
4. 点击「验证并添加」即可。

> 如果此前启用的内置 `tencent-cloud` 会产生企业版报错，建议停用内置预设，改用本插件提供的 `tencent-token-plan/*`：
> ```sh
> magpie provider off tencent-cloud
> ```

### 常用命令验证

```sh
magpie quota tencent-token-plan          # 查看通用版 + Hy 版个人套餐积分进度
magpie provider models tencent-token-plan # 刷新并查看个人版可用模型与能力
magpie provider test tencent-token-plan   # 测试对话连通性
```

## 权限说明（CAM 子账号如使用）

若使用主账号密钥可直接全量访问；若使用 CAM 子账号密钥，需确保具备 TokenHub 只读/个人套餐查询相关权限（`DescribeTokenPlanPersonalPackage`、`DescribeTokenPlanPersonalModelList`、`DescribeModelList`，若需自动取 Key 还需 `DescribeTokenPlanPersonalApiKey` / `DescribeTokenPlanPersonalApiKeySecret`）。

## 测试

```sh
npm test
```

## License

[MIT](LICENSE)
