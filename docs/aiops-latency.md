# AIOps 请求耗时对照 / AIOps request timing

[English README](../README.md#engineering--verification) · [中文 README](../README_zh.md#工程验证)

| 接口 / Endpoint | 语言 / Language | 优化前 / Before | 优化后 / After |
| --- | --- | ---: | ---: |
| What-if | English | 90.16 s | 35.66 s |
| What-if | 简体中文 | 89.37 s | 43.38 s |
| AutoFill | English | 25.36 s | 15.68 s |
| AutoFill | 简体中文 | 24.88 s | 15.25 s |

What-if 两个样本分别缩短约 60% 和 51%，输出从 408 → 190 和 402 → 249 tokens。AutoFill 仅加入计时，模型、输入 Prompt 与结果 tokens 均相同，其单次耗时变化归为运行波动。两条接口的主要等待均发生在 `AI.run()`。该阶段包括绑定往返和等待完整的非流式模型结果，无法拆分服务端排队、预填充和逐 token 生成。

What-if completed about 60% and 51% faster in the English and Chinese samples. AutoFill retained its model, prompt and token counts, so its observed change is run-to-run variation. The binding call dominated both routes and covered the round trip and wait for the complete model result.

## 测量边界 / Measurement scope

- 基线使用控制面提交 `3870e277e1e19f2405155e7ece3fead771d59d17` 的处理函数和临时阶段标记。优化版读取响应中的 [`Server-Timing`（MDN）](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Server-Timing)。两组使用本地 HTTP、隔离 D1、合成会话和测试 Siteverify。只有合成场景发往真实 [Workers AI 模型 Llama 4 Scout](https://developers.cloudflare.com/workers-ai/models/llama-4-scout-17b-16e-instruct/)，两组均用同一模型、`max_tokens: 1500` 和非流式响应。
- 每个表格列仅采一次成功请求，各接口的 D1 首次访问状态可能不同。表中的总计覆盖本地客户端发起 POST、服务端校验及读取完整 JSON。浏览器生成 Turnstile token 的时间在发起 POST 前。结果描述这组本地样本。Cloudflare 运行时计时在发生 I/O 后才前进，纯同步阶段部署后可能显示为 0。[Workers 计时文档](https://developers.cloudflare.com/workers/runtime-apis/performance/)
- Each column is a single successful loopback sample comparing baseline handlers from commit `3870e277e1e19f2405155e7ece3fead771d59d17` against the updated handlers using `Server-Timing` with the same synthetic scenario per language, local D1, a fixture session, test Siteverify, and real Workers AI (`max_tokens: 1500`, non-streaming). D1 initialization can vary by run. The client total ends after the complete validated JSON has been read, and browser challenge acquisition happens before the POST. Treat these figures as bounded local samples rather than global production latency guarantees.

## What-if · `POST /api/aiops`

场景为在 50 ms 的 RUN 网关延迟上增加 200 ms，并模拟 5% 丢包，保留节点位置。优化后的校验结果在两种语言中均返回 250 ms 网关延迟、5% 丢包、对应语言的简短分析，以及三个 `null` 坐标覆盖值。地图据此使用 RUN 的 W1、W2 和 W3。可在独立句子中用 `Move W3 to Tokyo.` 或 `将 W3 移到东京。` 明确请求迁移。只有该节点能使用经过校验的模型坐标。

Both languages returned a 250 ms gateway estimate, 5% simulated loss and a short explanation in the instruction language. Null coordinate overrides preserve the three RUN coordinates. A direct move command in its own sentence can permit a validated override for the named node.

性能采样时，英文结果的 `severity` 返回了空白字符。发布版校验会将空白或无法识别的值映射为黄色标记，并保留有效的红黄标记。表格保留性能采样时的原始耗时。

The timed English sample had a blank severity marker. The release validator maps blank or unrecognized values to yellow and preserves valid red and yellow markers. The tables retain the original measurements.

| 阶段 / Stage (ms) | EN 前 / Before | EN 后 / After | 中文前 / Before | 中文后 / After |
| --- | ---: | ---: | ---: | ---: |
| `origin` · 同源检查 / Same-origin check | 0.28 | 0.18 | 0.44 | 0.18 |
| `session` · 会话 / Session | 0.01 | 0.11 | 0.01 | 0.13 |
| `account` · D1 账户检查 / D1 account check | 12.61 | 128.84 | 13.50 | 125.32 |
| `request` · 请求解析与输入检查 / Input checks | 0.12 | 0.57 | 0.14 | 0.40 |
| `siteverify` · Turnstile 服务端验证 / Server verification | 308.70 | 305.30 | 335.44 | 311.66 |
| `quota` · 配额 / Quota | 19.97 | 42.10 | 20.57 | 36.77 |
| `prompt` · 构建 Prompt / Prompt assembly | 0.02 | 1.12 | 0.02 | 2.87 |
| `inference` · 等待完整 Workers AI 响应 / Complete AI result | 89,816.63 | 35,171.28 | 88,998.93 | 42,889.76 |
| `decode` · 模型 JSON 解码 / Model JSON decode | 0.09 | 0.00 | 0.08 | 0.01 |
| `validate` · 校验结果及坐标约束 / Result validation and coordinate policy | 2.17 | 2.72 | 2.24 | 2.49 |
| `response` · 编码 HTTP 响应 / Response encoding | 0.13 | 0.33 | 0.13 | 0.29 |
| **`total` · 服务端总计 / Server total** | **90,160.74** | **35,652.56** | **89,371.51** | **43,369.88** |
| **客户端读完完整 JSON / Client reads complete JSON** | **90,163.92** | **35,663.95** | **89,374.99** | **43,381.33** |
| 模型生成 tokens / Completion tokens | 408 | 190 | 402 | 249 |

## AutoFill · `POST /api/aiops/autofill`

两种语言均得到相同的规范化表单值。基础延迟 200 ms、抖动 20 ms、丢包率 5%、TTL 15 分钟。

Both languages produced a form with 200 ms base latency, 20 ms jitter, 5% simulated loss and a 15-minute TTL.

| 阶段 / Stage (ms) | EN 前 / Before | EN 后 / After | 中文前 / Before | 中文后 / After |
| --- | ---: | ---: | ---: | ---: |
| `origin` · 同源检查 / Same-origin check | 0.52 | 0.15 | 0.52 | 0.13 |
| `session` · 会话 / Session | 0.12 | 0.12 | 0.13 | 0.10 |
| `account` · D1 账户检查 / D1 account check | 99.94 | 105.81 | 97.42 | 99.23 |
| `request` · 请求解析与输入检查 / Input checks | 0.20 | 0.30 | 0.26 | 0.22 |
| `siteverify` · Turnstile 服务端验证 / Server verification | 337.44 | 320.95 | 358.80 | 325.51 |
| `quota` · 配额 / Quota | 26.66 | 31.10 | 26.49 | 28.07 |
| `prompt` · 构建 Prompt / Prompt assembly | 0.01 | 0.01 | 0.01 | 0.01 |
| `inference` · 等待完整 Workers AI 响应 / Complete AI result | 24,881.42 | 15,205.14 | 24,378.30 | 14,783.43 |
| `decode` · 模型 JSON 解码及规范化 / Model JSON decode and normalization | 0.06 | 0.06 | 0.06 | 0.07 |
| `validate` · 结果校验 / Result validation | 1.72 | 2.34 | 1.81 | 2.50 |
| `response` · 编码 HTTP 响应 / Response encoding | 0.29 | 0.36 | 0.29 | 0.42 |
| **`total` · 服务端总计 / Server total** | **25,348.40** | **15,666.35** | **24,864.10** | **15,239.69** |
| **客户端读完完整 JSON / Client reads complete JSON** | **25,362.41** | **15,682.14** | **24,877.80** | **15,250.62** |
| 模型生成 tokens / Completion tokens | 119 | 119 | 117 | 117 |

## 地图回归 / Map regression

回归测试使用 LGPA 计算 RUN 的 W2，再渲染实际 WorldMap 组件，比对 What-if 前后的两段 SVG 路径。还覆盖未解析的 W3、明确迁移、否定指令和地理冲突。对应测试在 [`chaos-params-and-telemetry.test.ts`](../tests/chaos-params-and-telemetry.test.ts)。本地 Edge 以合成 RUN 响应和上表的真实 What-if 结果复验英文与简体中文，两种语言均显示对应分析，W3 位置及两段 SVG 路径与 RUN 一致。

The regression computes W2 from RUN telemetry and renders the WorldMap component. It compares both SVG routes and covers a missing W3, explicit moves, negation and geographic conflicts. Local Edge replayed a synthetic RUN response and the measured What-if results. Both languages rendered the corresponding analysis and retained the RUN W3 position and both SVG paths.
