import test from "node:test"
import assert from "node:assert/strict"
import plugin from "../index.mjs"

const auth = {
  type: "api",
  key: "sk-tp-test",
  metadata: {
    secretId: "AKIDtest",
    secretKey: "SecretTest",
    site: "cn",
    series: "auto",
  },
}

test("merges USED_UP Common & ACTIVE Hy models, parses k/M ModelSpec limits, deduplicates and filters offline", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-23T12:00:00+08:00"))
  const seenOffsets = []
  t.mock.method(globalThis, "fetch", async (_url, opts) => {
    const action = opts.headers["X-TC-Action"]
    const body = JSON.parse(opts.body)

    if (action === "DescribeTokenPlanPersonalPackage") {
      return Response.json({
        Response: { PackageStatus: body.ProductType === "personal" ? "USED_UP" : "ACTIVE" },
      })
    }
    if (action === "DescribeTokenPlanPersonalModelList") {
      if (body.ProductType === "personal") {
        return Response.json({
          Response: {
            Models: [
              { ModelId: "hy4", DisplayName: "Hy4", Provider: "Tencent" },
              { ModelId: "deepseek-v4.1-flash-1017", DisplayName: "DeepSeek-V4.1-Flash-1017", Provider: "DeepSeek" },
              { ModelId: "kimi-k3", DisplayName: "Kimi K3", Provider: "Moonshot" },
              { ModelId: "legacy-model", DisplayName: "Legacy", Provider: "Other" },
            ],
          },
        })
      }
      if (body.ProductType === "personal-hunyuan") {
        return Response.json({
          Response: {
            Models: [
              { ModelId: "hy4", DisplayName: "Hy4", Provider: "Tencent" },
              { ModelId: "hy3", DisplayName: "Hy3", Provider: "Tencent" },
            ],
          },
        })
      }
    }
    if (action === "DescribeModelList") {
      seenOffsets.push(body.Offset)
      if (body.Offset === 0) {
        return Response.json({
          Response: {
            TotalCount: 105,
            ModelSet: [
              {
                ModelId: "hy4",
                DisplayName: "Hy4",
                Status: "online",
                Tags: ["文本生成", "深度思考", "视觉理解"],
                ModelSpec: { ContextLength: "1024k", MaxOutputToken: "64k" },
              },
              {
                ModelId: "deepseek-v4.1-flash-1017",
                DisplayName: "DeepSeek-V4.1-Flash-1017",
                Status: "online",
                Tags: ["文本生成", "视觉理解", "深度思考"],
                ModelSpec: { ContextLength: "1024K", MaxOutputToken: "384k" },
              },
              {
                ModelId: "kimi-k3",
                DisplayName: "Kimi K3",
                Status: "online",
                Tags: ["深度思考", "文本生成", "视觉理解"],
                ModelSpec: { ContextLength: "1M", MaxOutputToken: "1024k" },
              },
            ],
          },
        })
      }
      if (body.Offset === 100) {
        return Response.json({
          Response: {
            TotalCount: 105,
            ModelSet: [
              {
                ModelId: "hy3",
                DisplayName: "Hy3",
                Status: "online",
                Tags: ["深度思考", "文本生成"],
                ModelSpec: { ContextLength: "256k", MaxOutputToken: "128k" },
              },
              {
                ModelId: "legacy-model",
                DisplayName: "Legacy",
                Status: "offline",
                Tags: [],
                ModelSpec: { ContextLength: "32k", MaxOutputToken: "4k" },
              },
            ],
          },
        })
      }
    }
    assert.fail(`Unexpected action: ${action}`)
  })

  const previous = {
    hy4: { options: { custom: true }, variants: { high: { reasoningEffort: "high" } } },
  }
  const models = await (await plugin.server()).provider.models({ models: previous }, { auth })

  assert.deepEqual(seenOffsets, [0, 100])
  assert.deepEqual(Object.keys(models), ["hy4", "deepseek-v4.1-flash-1017", "kimi-k3", "hy3"])

  assert.equal(models.hy4.name, "Hy4 · 通用版/Hy 版")
  assert.equal(models.hy4.api.url, "https://tokenhub.tencentmaas.com/plan/v3")
  assert.equal(models.hy4.api.npm, "@ai-sdk/openai-compatible")
  assert.deepEqual(models.hy4.limit, { context: 1024000, output: 64000 })
  assert.equal(models.hy4.capabilities.reasoning, true)
  assert.equal(models.hy4.capabilities.input.image, true)
  assert.equal(models.hy4.capabilities.toolcall, true)
  assert.deepEqual(models.hy4.options, { custom: true })
  assert.deepEqual(models.hy4.variants, { high: { reasoningEffort: "high" } })

  assert.deepEqual(models["deepseek-v4.1-flash-1017"].limit, { context: 1024000, output: 384000 })
  assert.equal(models["deepseek-v4.1-flash-1017"].capabilities.reasoning, true)
  assert.equal(models["deepseek-v4.1-flash-1017"].capabilities.input.image, true)

  assert.deepEqual(models["kimi-k3"].limit, { context: 1000000, output: 1024000 })

  assert.deepEqual(models.hy3.limit, { context: 256000, output: 128000 })
  assert.equal(models.hy3.capabilities.reasoning, true)
  assert.equal(models.hy3.capabilities.input.image, false)
})

test("only queries active/owned series when one series is UNPURCHASED", async (t) => {
  const modelQueries = []
  t.mock.method(globalThis, "fetch", async (_url, opts) => {
    const action = opts.headers["X-TC-Action"]
    const body = JSON.parse(opts.body)
    if (action === "DescribeTokenPlanPersonalPackage") {
      return Response.json({
        Response: { PackageStatus: body.ProductType === "personal-hunyuan" ? "ACTIVE" : "UNPURCHASED" },
      })
    }
    if (action === "DescribeTokenPlanPersonalModelList") {
      modelQueries.push(body.ProductType)
      return Response.json({ Response: { Models: [{ ModelId: "hy4", DisplayName: "Hy4" }] } })
    }
    if (action === "DescribeModelList") {
      return Response.json({ Response: { TotalCount: 0, ModelSet: [] } })
    }
    assert.fail(`Unexpected action: ${action}`)
  })

  const models = await (await plugin.server()).provider.models({ models: {} }, { auth })
  assert.deepEqual(modelQueries, ["personal-hunyuan"])
  assert.deepEqual(Object.keys(models), ["hy4"])
})

test("keeps personal model list when DescribeModelList fails", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-23T12:00:00+08:00"))
  t.mock.method(globalThis, "fetch", async (_url, opts) => {
    const action = opts.headers["X-TC-Action"]
    if (action === "DescribeTokenPlanPersonalPackage") {
      return Response.json({ Response: { PackageStatus: "ACTIVE" } })
    }
    if (action === "DescribeTokenPlanPersonalModelList") {
      return Response.json({ Response: { Models: [{ ModelId: "hy3", DisplayName: "Hy3" }] } })
    }
    if (action === "DescribeModelList") {
      throw new Error("catalog error")
    }
    assert.fail(`Unexpected action: ${action}`)
  })

  const models = await (await plugin.server()).provider.models({ models: {} }, { auth })
  assert.deepEqual(Object.keys(models), ["hy3"])
  assert.deepEqual(models.hy3.limit, { context: 128000, output: 16384 })
})

test("unauthenticated listing preserves host fallback", async () => {
  const server = await plugin.server()
  const fallback = { hy4: { id: "hy4" } }
  assert.equal(await server.provider.models({ models: fallback }), fallback)
})

function mockDiscovery(t, { models = [], catalog = [], status = "ACTIVE" }) {
  t.mock.method(globalThis, "fetch", async (_url, opts) => {
    const action = opts.headers["X-TC-Action"]
    const { Offset, ProductType } = JSON.parse(opts.body)
    if (action === "DescribeTokenPlanPersonalPackage") return Response.json({ Response: { PackageStatus: status } })
    if (action === "DescribeTokenPlanPersonalModelList") {
      const items = Array.isArray(models) ? models : models[ProductType]
      if (items instanceof Error) throw items
      return Response.json({ Response: { Models: items } })
    }
    assert.equal(action, "DescribeModelList")
    const page = catalog[Offset / 100] ?? []
    if (page instanceof Error) throw page
    return Response.json({ Response: { ModelSet: page, TotalCount: catalog.length * 100 } })
  })
}

test("API-key defaults use current IDs and Hy4 limits without network access", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected request"))
  const server = await plugin.server()
  const cfg = {}
  await server.config(cfg)
  const provider = cfg.provider["tencent-token-plan"]
  const models = await server.provider.models(provider, { auth: { type: "api", key: "test" } })
  for (const id of ["hy4", "hy4-flash"]) {
    assert.deepEqual(models[id].limit, { context: 1_024_000, output: 64_000 })
    assert.equal(models[id].capabilities.input.image, true)
  }
  assert.ok(models["deepseek-v4.1-flash-1214"] && models["glm-5.4"] && models["minimax-m4-highspeed"])
  assert.equal(models["deepseek-v4-pro-0813"].capabilities.input.image, false)
  assert.ok(!models["hy4-preview"] && !models.hy3 && !models["hy4.1-flash"])
  assert.equal(fetch.mock.callCount(), 0)
})

test("announced retirements apply at Beijing midnight even with a stale catalog", async (t) => {
  let now = Date.parse("2026-12-30T00:00:00+08:00") - 1
  t.mock.method(Date, "now", () => now)
  mockDiscovery(t, {
    models: [{ ModelId: " HY4-PREVIEW " }, { ModelId: "hy3" }],
    catalog: [[{ ModelId: "hy3", Status: "online" }]],
  })
  const { provider } = await plugin.server()
  const models = await provider.models({ models: {} }, { auth })
  assert.deepEqual(Object.keys(models), ["hy3"])
  now++
  assert.deepEqual(await provider.models({ models }, { auth }), {})
})

test("empty or fully offline results never restore stale host models", async (t) => {
  const models = [{ ModelId: "a", Status: "PRE_OFFLINE" }, { ModelId: "b" }]
  mockDiscovery(t, { models, catalog: [[{ ModelId: "B", Status: " discontinued " }]] })
  const { provider } = await plugin.server()
  const host = { models: { a: { id: "a" }, b: { id: "b" } } }
  assert.deepEqual(await provider.models(host, { auth }), {})
  models.length = 0
  assert.deepEqual(await provider.models(host, { auth }), {})
})

test("no purchased series means no model or catalog requests", async (t) => {
  mockDiscovery(t, { status: "UNPURCHASED", models: [{ ModelId: "not-owned" }] })
  const models = await (await plugin.server()).provider.models({ models: { old: {} } }, { auth })
  assert.deepEqual(models, {})
  assert.equal(globalThis.fetch.mock.callCount(), 2)
})

test("new IDs come from personal lists only; partial pages preserve valid specs and capabilities", async (t) => {
  mockDiscovery(t, {
    models: {
      personal: [{ ModelId: " OTHER " }, { ModelId: "hy4-flash" }],
      "personal-hunyuan": [{ ModelId: "Hy4.1-Flash", Tags: ["图片理解"] }, { ModelId: "HY4-FLASH" }],
    },
    catalog: [
      [{ ModelId: "hy4.1-flash", Tags: ["深度思考（保留式思考）", "Function Calling"], ModelSpec: { ContextLength: "2M" } }],
      new Error("page unavailable"),
      [{ ModelId: "other", ModelSpec: { MaxOutputToken: "32K" } }, { ModelId: "not-in-plan" }],
    ],
  })
  const previous = { other: { capabilities: { reasoning: true, input: { image: true }, toolcall: false }, limit: { context: 250_000 } } }
  const { provider } = await plugin.server()
  const models = await provider.models({ models: previous }, { auth })
  assert.deepEqual(Object.keys(models), ["other", "hy4-flash", "hy4.1-flash"])
  const next = models["hy4.1-flash"]
  assert.equal(next.api.id, "hy4.1-flash")
  assert.equal(next.limit.context, 2_000_000)
  assert.ok(next.capabilities.input.image && next.capabilities.reasoning && next.capabilities.toolcall)
  assert.equal(next.name, "hy4.1-flash · Hy 版")
  assert.deepEqual(models.other.limit, { context: 250_000, output: 32_000 })
  assert.ok(models.other.capabilities.reasoning && models.other.capabilities.input.image)
  assert.equal(models.other.capabilities.toolcall, false)
  assert.equal(models.other.name, "other · 通用版")
  assert.equal(models["hy4-flash"].name, "hy4-flash · 通用版/Hy 版")
  assert.equal(models["hy4-flash"].limit.output, 64_000)
  const refreshed = await provider.models({ models }, { auth })
  assert.equal(refreshed["hy4-flash"].name, models["hy4-flash"].name)
})

test("model list errors are not authoritative empty results", async (t) => {
  const replies = { personal: new Error("unavailable"), "personal-hunyuan": [{ ModelId: "hy4" }] }
  mockDiscovery(t, { models: replies })
  const { provider } = await plugin.server()
  assert.deepEqual(Object.keys(await provider.models({}, { auth })), ["hy4"])
  replies["personal-hunyuan"] = new Error("failed")
  await assert.rejects(provider.models({}, { auth }), /unavailable/)
})
