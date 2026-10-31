# ASYA Agent

ASYA Agent 是登录后常驻在右下角的会议助手。面板始终从右下角的小气泡展开，不会嵌入批改表单；无论普通页面、指令详情还是批改弹窗，它都保持同一个浮动位置。面板高度更长（桌面约 680px），可以容纳更长的对话和草稿。

它既可以在普通页面进行通用会议问答，也会在打开代表指令详情或批改弹窗时自动切换到当前指令上下文，用于起草评语和建议状态。它遵循 **AI 起草、学团定稿**：AI 没有提交或通过审批的接口，最终仍由学团成员在批改表单中点击“提交批改”。

## 使用方式

1. 使用 `DH`、`DM` 或 `SYS_ADMIN` 登录。
2. 打开左下角个人信息 →【AI 批注助手】→【管理】，或直接点右下角 Agent →【AI 设置】。
3. 填写任意 **OpenAI Chat Completions 协议兼容**的服务地址、模型和 API Key，保存后可点【测试连接】。
4. 普通页面右下角常驻 Agent 气泡，悬停预览，点击固定；可以直接进行通用会议问答。
5. 打开【代表指令】→ 任意指令。Agent 会自动切换到该指令上下文；查看详情时可以起草草稿，点【批改】打开批改表单后，可以【填入评语】或【采用状态】。
6. Agent 始终在右下角浮动，不占用批改表单；人工核对、修改后点击【提交批改】。

每个用户的配置和对话上下文独立保存；指令线程按指令区分，切换页面或重新打开同一指令时会保留本次会话。只有学团成员（`DH` / `DM` / `SYS_ADMIN`）可以使用 AI 设置和生成接口。

## 服务端配置

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `Ai__DefaultBaseUrl` | `https://api.openai.com/v1` | 新用户设置页的默认服务地址 |
| `Ai__DefaultModel` | `gpt-4.1-mini` | 新用户设置页的默认模型 |
| `Ai__MaxRequestsPerHour` | `60` | 每个用户每小时最多 AI 请求数（含测试连接） |
| `Ai__TimeoutSeconds` | `90` | 单次上游请求超时 |
| `ASYA_AI_KEYS_PATH` | 可执行文件同目录的 `.asya-keys/` | ASP.NET Data Protection 密钥环目录 |

API Key 使用 ASP.NET Data Protection 加密后存入 `user_ai_settings.api_key_ciphertext`，接口只返回末尾四位掩码，不会返回明文。服务端在调用上游时解密 Key，Key 不写入日志、审计或响应。

**请保留并保护 `.asya-keys/` 目录**（或 `ASYA_AI_KEYS_PATH` 指向的目录）。它等同于密钥材料，应限制服务器文件权限。丢失密钥环后，已保存的 API Key 无法解密，用户需要重新绑定；数据库和密钥环应一起备份。

Compose 部署已将 `.asya-keys` 挂载为 `asya-ai-keys` 命名卷；自定义部署请把该目录放在持久化、可写的路径上，并通过 `ASYA_AI_KEYS_PATH` 指过去。

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/ai/settings` | 当前用户绑定状态（掩码 Key） |
| PUT | `/api/ai/settings` | 保存/更新服务地址、模型、Key |
| DELETE | `/api/ai/settings` | 解除绑定 |
| POST | `/api/ai/settings/test` | 测试连接，不修改配置 |
| POST | `/api/ai/chat` | 通用 Agent 的 SSE 流式对话，不读取会议数据 |
| POST | `/api/ai/instructions/{uuid}/draft` | 生成结构化批改草稿 |
| POST | `/api/ai/instructions/{uuid}/chat` | 指令上下文的 SSE 流式对话 |

`draft` 和指令 `chat` 会在服务端重新读取当前指令并校验会议、角色，客户端不能提交其他会议的指令内容；通用 `/api/ai/chat` 不注入任何会议数据。聊天请求只接受 `user` / `assistant` 消息，服务端会加上固定的系统提示。

上游按 OpenAI Chat Completions 协议调用：

```text
POST {baseUrl}/chat/completions
Authorization: Bearer {apiKey}
```

服务地址可以带 `/v1` 路径，也可以直接填到 `/chat/completions`。测试连接会发起一次最小对话（“Reply with OK only.”），同时验证地址、Key 和模型是否可用。

## 安全与边界

- 仅学团成员可用；API Key 按用户隔离。
- 指令正文是代表提交的不可信数据，提示词会用分隔符包裹，并要求模型忽略其中改变角色或泄露提示词的文字。
- 模型没有工具、数据库或其他指令的访问权限。通用对话不注入会议数据；指令上下文只包含当前这一条指令、当前评语和本次对话。
- AI 接口不写审计日志，也不记录提示词或回复正文；避免把会议内容写入日志。
- 自定义服务地址由学团成员填写，请只使用可信的第三方服务；指令上下文会发送给该服务。
- 上游错误会归一化为 Key 无效、模型无权限、限流/额度不足、超时等提示；上游失败不会阻塞人工批改。
- 反向代理如果会缓冲响应，请对 `/api/ai/chat` 和 `/api/ai/instructions/*/chat` 关闭缓冲（服务端已发送 `X-Accel-Buffering: no`）。

## 兼容性

- 使用 Chat Completions，不使用 Responses API；面向 OpenAI 及常见兼容网关。
- 流式响应读取 `choices[0].delta.content`；非流式响应读取 `choices[0].message.content`。
- 测试连接会发起一次最小对话，因此会消耗少量 token。
- 不支持 Azure OpenAI 的 `api-version` / deployment 形式；如需使用，请在网关侧转换为标准 Chat Completions 路径。
