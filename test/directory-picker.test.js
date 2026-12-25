import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, readFileSync, rmSync } from 'node:fs'
import {
  DIRECTORY_PICKER_YAML_SNIPPET,
  inspectDirectoryPickerPatchContent,
  applyDirectoryPickerBrowsePatch,
  removeDirectoryPickerBrowsePatch,
  inspectRuntimeDirectoryPicker,
  bindDirectoryPickerRuntime,
  getDirectoryPickerStatus,
  enableDirectoryPickerBrowse,
  disableDirectoryPickerBrowse,
  resolveDirectoryPickerPatchPath,
} from '../lib/bridge/directory-picker.js'
import { SessionStore } from '../lib/auth/token.js'
import { createRoutes } from '../lib/routes/api.js'
import { EventEmitter } from 'node:events'

test('目录选择器（directory-picker）检测与幂等去重补丁测试', async (t) => {
  await t.test('空配置或仅含常规插件时判定为未启用且非 partial', () => {
    const baseYaml = [
      '- insert:',
      '    - id: remote-mobile',
      "      name: 'dsh-remote-mobile'",
      '',
    ].join('\n')

    const info = inspectDirectoryPickerPatchContent(baseYaml)
    assert.equal(info.autoDisabled, false)
    assert.equal(info.hostBrowseInserted, false)
    assert.equal(info.uiBrowseInserted, false)
    assert.equal(info.configured, false)
    assert.equal(info.partial, false)
  })

  await t.test('首次注入完整补丁，且连续多次调用保持严格幂等去重（不产生重复块）', () => {
    const baseYaml = [
      '- insert:',
      '    - id: remote-mobile',
      "      name: 'dsh-remote-mobile'",
      '',
    ].join('\n')

    const first = applyDirectoryPickerBrowsePatch(baseYaml)
    assert.equal(first.changed, true)
    assert.equal(inspectDirectoryPickerPatchContent(first.content).configured, true)

    // 检查各关键 ID 仅出现一次（使用行尾锚点区分 directory-picker 与 directory-picker-browse）
    assert.equal((first.content.match(/id:\s*directory-picker\s*$/gm) || []).length, 1)
    assert.equal((first.content.match(/id:\s*directory-picker-browse\s*$/gm) || []).length, 1)
    assert.equal((first.content.match(/id:\s*ui-directory-picker-browse\s*$/gm) || []).length, 1)

    // 第二次、第三次调用：完全幂等，changed 为 false，内容不变
    const second = applyDirectoryPickerBrowsePatch(first.content)
    assert.equal(second.changed, false)
    assert.equal(second.content, first.content)
  })

  await t.test('去重场景 1：已存在 `- id: directory-picker`（未设 disabled 或 disabled: false）时就地更新，不新增第二个条目', () => {
    const existingAuto = [
      '- id: directory-picker',
      '  disabled: false',
      '- insert:',
      '    - id: remote-mobile',
      "      name: 'dsh-remote-mobile'",
      '',
    ].join('\n')

    const patched = applyDirectoryPickerBrowsePatch(existingAuto)
    assert.equal(patched.changed, true)
    assert.equal(inspectDirectoryPickerPatchContent(patched.content).configured, true)
    assert.equal(
      (patched.content.match(/^-\s*id:\s*directory-picker\s*$/gm) || []).length,
      1,
      '严禁产生重复的 - id: directory-picker 块'
    )
    assert.ok(!patched.content.includes('disabled: false'))
  })

  await t.test('去重场景 2：已手动配置过其中一个 browse 插件时，仅补充缺失的另一项，绝不重复插入', () => {
    const partialYaml = [
      '- id: directory-picker',
      '  disabled: true',
      '- insert:',
      '    - id: remote-mobile',
      "      name: 'dsh-remote-mobile'",
      '    - id: directory-picker-browse',
      "      name: '@deepseek-ai/dsh-host-directory-picker-browse'",
      '',
    ].join('\n')

    const infoBefore = inspectDirectoryPickerPatchContent(partialYaml)
    assert.equal(infoBefore.configured, false)
    assert.equal(infoBefore.partial, true)
    assert.equal(infoBefore.autoDisabled, true)
    assert.equal(infoBefore.hostBrowseInserted, true)
    assert.equal(infoBefore.uiBrowseInserted, false)

    const patched = applyDirectoryPickerBrowsePatch(partialYaml)
    assert.equal(patched.changed, true)
    assert.equal(inspectDirectoryPickerPatchContent(patched.content).configured, true)
    assert.equal((patched.content.match(/dsh-host-directory-picker-browse/g) || []).length, 1)
    assert.equal((patched.content.match(/dsh-client-ui-directory-picker-browse/g) || []).length, 1)
    assert.equal((patched.content.match(/^-\s*id:\s*directory-picker\s*$/gm) || []).length, 1)
  })

  await t.test('还原场景：移除补丁后完整保留用户原有的其他插件与配置', () => {
    const original = [
      '- id: locale',
      '  config:',
      '    preference: zh',
      '- insert:',
      '    - id: remote-mobile',
      "      name: 'dsh-remote-mobile'",
      '',
    ].join('\n')

    const applied = applyDirectoryPickerBrowsePatch(original)
    assert.equal(inspectDirectoryPickerPatchContent(applied.content).configured, true)

    const removed = removeDirectoryPickerBrowsePatch(applied.content)
    assert.equal(removed.changed, true)
    assert.equal(inspectDirectoryPickerPatchContent(removed.content).configured, false)
    assert.equal(removed.content, original)
  })

  await t.test('还原场景 2：当 browse 与其他插件共用同一个 - insert: 块时，仅移除 browse 子项并保留共用 insert 块', () => {
    const sharedInsert = [
      '- id: directory-picker',
      '  disabled: true',
      '- insert:',
      '    - id: remote-mobile',
      "      name: 'dsh-remote-mobile'",
      '    - id: directory-picker-browse',
      "      name: '@deepseek-ai/dsh-host-directory-picker-browse'",
      '    - id: ui-directory-picker-browse',
      "      name: '@deepseek-ai/dsh-client-ui-directory-picker-browse'",
      '',
    ].join('\n')

    const removed = removeDirectoryPickerBrowsePatch(sharedInsert)
    assert.equal(removed.changed, true)
    assert.ok(removed.content.includes("name: 'dsh-remote-mobile'"))
    assert.ok(!removed.content.includes('directory-picker-browse'))
    assert.ok(!removed.content.includes('ui-directory-picker-browse'))
    assert.ok(!removed.content.includes('directory-picker'))
  })

  await t.test('运行时 Loader 探测：准确识别 auto 与 browse 激活态及 restartRequired', () => {
    const tmpFile = `/tmp/dsh-dir-picker-test-${Date.now()}.yml`
    writeFileSync(
      tmpFile,
      "- insert:\n    - id: remote-mobile\n      name: 'dsh-remote-mobile'\n",
      'utf8'
    )

    // 模拟运行时仍处于默认 auto 激活态
    const mockCtxAuto = {
      get(name) {
        if (name === 'loader') {
          return {
            entries: () => [
              {
                id: 'directory-picker',
                options: { name: '@deepseek-ai/dsh-host-directory-picker-auto' },
                disabled: false,
              },
            ],
          }
        }
        return undefined
      },
    }

    bindDirectoryPickerRuntime(mockCtxAuto, () => true)
    const statusBefore = getDirectoryPickerStatus(tmpFile)
    assert.equal(statusBefore.patchEnabled, false)
    assert.equal(statusBefore.runtimeActive, false)
    assert.equal(statusBefore.needsWarning, true)

    // 一键写入开启 browse 后：配置文件已开启，但运行时 loader 仍是 auto，因此 restartRequired 为 true，needsWarning 消除
    const enabledRes = enableDirectoryPickerBrowse(tmpFile)
    assert.equal(enabledRes.changed, true)
    assert.equal(enabledRes.patchEnabled, true)
    assert.equal(enabledRes.runtimeActive, false)
    assert.equal(enabledRes.restartRequired, true)
    assert.equal(enabledRes.needsWarning, false)

    // 模拟重启/HMR 后 loader 已加载 browse
    const mockCtxBrowse = {
      get(name) {
        if (name === 'loader') {
          return {
            entries: () => [
              {
                id: 'directory-picker',
                options: { name: '@deepseek-ai/dsh-host-directory-picker-auto' },
                disabled: true,
              },
              {
                id: 'directory-picker-browse',
                options: { name: '@deepseek-ai/dsh-host-directory-picker-browse' },
                disabled: false,
              },
              {
                id: 'ui-directory-picker-browse',
                options: { name: '@deepseek-ai/dsh-client-ui-directory-picker-browse' },
                disabled: false,
              },
            ],
          }
        }
        return undefined
      },
    }

    bindDirectoryPickerRuntime(mockCtxBrowse, () => true)
    const statusAfterReload = getDirectoryPickerStatus(tmpFile)
    assert.equal(statusAfterReload.patchEnabled, true)
    assert.equal(statusAfterReload.runtimeActive, true)
    assert.equal(statusAfterReload.restartRequired, false)
    assert.equal(statusAfterReload.needsWarning, false)

    // 恢复 PC 原生目录选择器
    const disabledRes = disableDirectoryPickerBrowse(tmpFile)
    assert.equal(disabledRes.changed, true)
    assert.equal(disabledRes.patchEnabled, false)

    bindDirectoryPickerRuntime(null, () => true)
    rmSync(tmpFile, { force: true })
  })

  await t.test('Issue #16：DSH auto 已解析为 browse（directoryPicker.capability / allowsRemoteAuthorities）时不再误报 needsWarning 或 restartRequired', () => {
    const tmpFile = `/tmp/dsh-dir-picker-issue16-${Date.now()}.yml`
    writeFileSync(
      tmpFile,
      "- insert:\n    - id: remote-mobile\n      name: 'dsh-remote-mobile'\n",
      'utf8'
    )

    // 场景 1：auto 仍在启用，但官方 directoryPicker.capability().kind === 'browse'
    const mockCtxCapBrowse = {
      get(name) {
        if (name === 'directoryPicker') {
          return { capability: () => ({ kind: 'browse' }) }
        }
        if (name === 'loader') {
          return {
            entries: () => [
              { id: 'directory-picker', options: { name: '@deepseek-ai/dsh-host-directory-picker-auto' }, disabled: false },
              { id: 'ui-directory-picker-browse', options: { name: '@deepseek-ai/dsh-client-ui-directory-picker-browse' }, disabled: false },
            ],
          }
        }
        return undefined
      },
    }
    bindDirectoryPickerRuntime(mockCtxCapBrowse, () => true)
    const statusCap = getDirectoryPickerStatus(tmpFile)
    assert.equal(statusCap.patchEnabled, false)
    assert.equal(statusCap.runtimeActive, true)
    assert.equal(statusCap.needsWarning, false)
    assert.equal(statusCap.restartRequired, false)

    // 场景 2：无 directoryPicker 服务，但 auto 在内存挂载了 browse 或 connection.allowsRemoteAuthorities === true
    const mockCtxRemoteAuth = {
      get(name) {
        if (name === 'connection') return { allowsRemoteAuthorities: true }
        if (name === 'loader') {
          return {
            entries: () => [
              { id: 'directory-picker', options: { name: '@deepseek-ai/dsh-host-directory-picker-auto' }, disabled: false },
            ],
          }
        }
        return undefined
      },
    }
    bindDirectoryPickerRuntime(mockCtxRemoteAuth, () => true)
    const statusRemote = getDirectoryPickerStatus(tmpFile)
    assert.equal(statusRemote.runtimeActive, true)
    assert.equal(statusRemote.needsWarning, false)
    assert.equal(statusRemote.restartRequired, false)

    bindDirectoryPickerRuntime(null, () => true)
    rmSync(tmpFile, { force: true })
  })

  await t.test('Issue #16：resolveDirectoryPickerPatchPath 优先跟随当前 profileContext / DSH_PROFILE_DIR / DSH_PROFILE', () => {
    const prevProfileDir = process.env.DSH_PROFILE_DIR
    const prevProfile = process.env.DSH_PROFILE
    try {
      delete process.env.DSH_PROFILE_DIR
      delete process.env.DSH_PROFILE

      // 1. 优先读取运行时 profileContext.patchPath（如 DSH Desktop 的 profiles/desktop）
      const desktopCtx = {
        get(name) {
          if (name === 'profileContext') {
            return {
              name: 'desktop',
              dir: '/mock/harness/profiles/desktop',
              patchPath: '/mock/harness/profiles/desktop/cordis.patch.yml',
            }
          }
          return undefined
        },
      }
      assert.equal(
        resolveDirectoryPickerPatchPath(undefined, desktopCtx),
        '/mock/harness/profiles/desktop/cordis.patch.yml'
      )

      // 2. 其次读取 DSH_PROFILE_DIR
      process.env.DSH_PROFILE_DIR = '/mock/env/profiles/custom'
      assert.equal(
        resolveDirectoryPickerPatchPath(undefined, null),
        '/mock/env/profiles/custom/cordis.patch.yml'
      )

      // 3. 再次读取 DSH_PROFILE
      delete process.env.DSH_PROFILE_DIR
      process.env.DSH_PROFILE = 'desktop'
      assert.ok(resolveDirectoryPickerPatchPath(undefined, null).endsWith('/profiles/desktop/cordis.patch.yml'))
    } finally {
      if (prevProfileDir === undefined) delete process.env.DSH_PROFILE_DIR
      else process.env.DSH_PROFILE_DIR = prevProfileDir
      if (prevProfile === undefined) delete process.env.DSH_PROFILE
      else process.env.DSH_PROFILE = prevProfile
    }
  })

  await t.test('POST /api/remote-mobile/directory-picker 路由开启与关闭闭环', async () => {
    const tmpFile = `/tmp/dsh-dir-picker-route-${Date.now()}.yml`
    writeFileSync(
      tmpFile,
      "- insert:\n    - id: remote-mobile\n      name: 'dsh-remote-mobile'\n",
      'utf8'
    )

    const store = new SessionStore({ devicesFile: `/tmp/dsh-dp-devices-${Date.now()}.json` })
    const routes = createRoutes(store, undefined, { patchFilePath: tmpFile })
    const dpRoute = routes.find((r) => r.path === '/api/remote-mobile/directory-picker')
    assert.ok(dpRoute)

    const callRoute = async (body) => {
      const req = new EventEmitter()
      req.method = 'POST'
      req.headers = {}
      let status = 200
      let raw = ''
      const res = {
        writeHead(code) { status = code },
        end(chunk) { if (chunk) raw += chunk },
      }
      process.nextTick(() => {
        req.emit('data', Buffer.from(JSON.stringify(body)))
        req.emit('end')
      })
      await dpRoute.handler(req, res)
      return { status, json: JSON.parse(raw) }
    }

    // 1. 非布尔值参数返回 400
    const bad = await callRoute({ enabled: 'yes' })
    assert.equal(bad.status, 400)

    // 2. 开启网页目录选择器
    const resEnable = await callRoute({ enabled: true })
    assert.equal(resEnable.status, 200)
    assert.equal(resEnable.json.success, true)
    assert.equal(resEnable.json.changed, true)
    assert.equal(resEnable.json.directoryPicker.patchEnabled, true)

    // 3. 重复开启：幂等不报错，changed 为 false
    const resEnableAgain = await callRoute({ enabled: true })
    assert.equal(resEnableAgain.status, 200)
    assert.equal(resEnableAgain.json.changed, false)
    assert.equal(resEnableAgain.json.directoryPicker.patchEnabled, true)

    // 4. 关闭并恢复原生选择器
    const resDisable = await callRoute({ enabled: false })
    assert.equal(resDisable.status, 200)
    assert.equal(resDisable.json.changed, true)
    assert.equal(resDisable.json.directoryPicker.patchEnabled, false)
    assert.ok(readFileSync(tmpFile, 'utf8').includes('dsh-remote-mobile'))

    rmSync(tmpFile, { force: true })
  })

  await t.test('Issue #19：DSH ≥ 0.2.3-alpha.3 常驻双 Factory 架构下阻止写入旧补丁、消除假绿灯并支持一键清理', async () => {
    const tmpFile = `/tmp/dsh-dir-picker-issue19-${Date.now()}.yml`
    const baseContent = "- insert:\n    - id: remote-mobile\n      name: 'dsh-remote-mobile'\n"
    writeFileSync(tmpFile, baseContent, 'utf8')

    // 1. 新版常驻双 Factory + auto 解析为 native（无旧补丁）
    const mockNewArchNative = {
      get(name) {
        if (name === 'directoryPicker') return { capability: () => ({ kind: 'native' }) }
        if (name === 'loader') {
          return {
            entries: () => [
              { id: 'directory-picker', options: { name: '@deepseek-ai/dsh-host-directory-picker-auto' }, disabled: false },
              { id: 'ui-directory-picker-browse', options: { name: '@deepseek-ai/dsh-client-ui-directory-picker-browse' }, disabled: false },
              { id: 'ui-directory-picker-native', options: { name: '@deepseek-ai/dsh-client-ui-directory-picker-native' }, disabled: false },
            ],
          }
        }
        return undefined
      },
    }
    bindDirectoryPickerRuntime(mockNewArchNative, () => true)
    const statusNative = getDirectoryPickerStatus(tmpFile)
    assert.equal(statusNative.legacyPatchUnsupported, true)
    assert.equal(statusNative.legacyPatchConflict, false)
    assert.equal(statusNative.runtimeActive, false)
    assert.equal(statusNative.needsWarning, true)
    assert.equal(statusNative.yamlSnippet, '')

    // 2. 新版下通过 POST 尝试写入旧补丁 -> 必须返回 409 且不修改配置文件
    const store = new SessionStore({ devicesFile: `/tmp/dsh-dp19-devices-${Date.now()}.json` })
    const routes = createRoutes(store, undefined, { patchFilePath: tmpFile })
    const dpRoute = routes.find((r) => r.path === '/api/remote-mobile/directory-picker')
    const callRoute = async (body) => {
      const req = new EventEmitter()
      req.method = 'POST'
      req.headers = {}
      let status = 200
      let raw = ''
      const res = {
        writeHead(code) { status = code },
        end(chunk) { if (chunk) raw += chunk },
      }
      process.nextTick(() => {
        req.emit('data', Buffer.from(JSON.stringify(body)))
        req.emit('end')
      })
      await dpRoute.handler(req, res)
      return { status, json: JSON.parse(raw) }
    }

    const blocked = await callRoute({ enabled: true })
    assert.equal(blocked.status, 409)
    assert.equal(blocked.json.success, false)
    assert.equal(blocked.json.code, 'LEGACY_PATCH_UNSUPPORTED')
    assert.equal(readFileSync(tmpFile, 'utf8'), baseContent)

    // 3. 新版下存在旧补丁残留且 auto 被禁用：即便 Host 端 directoryPicker.capability().kind === 'browse'，
    //    也绝不能误报“假绿灯”，必须标记 legacyPatchConflict: true 且 runtimeActive: false
    writeFileSync(tmpFile, `${baseContent}\n${DIRECTORY_PICKER_YAML_SNIPPET}\n`, 'utf8')
    const mockNewArchLegacyConflict = {
      get(name) {
        if (name === 'directoryPicker') return { capability: () => ({ kind: 'browse' }) }
        if (name === 'loader') {
          return {
            entries: () => [
              { id: 'directory-picker', options: { name: '@deepseek-ai/dsh-host-directory-picker-auto' }, disabled: true },
              { id: 'directory-picker-browse', options: { name: '@deepseek-ai/dsh-host-directory-picker-browse' }, disabled: false },
              { id: 'ui-directory-picker-browse', options: { name: '@deepseek-ai/dsh-client-ui-directory-picker-browse' }, disabled: false },
              { id: 'ui-directory-picker-native', options: { name: '@deepseek-ai/dsh-client-ui-directory-picker-native' }, disabled: false },
            ],
          }
        }
        return undefined
      },
    }
    bindDirectoryPickerRuntime(mockNewArchLegacyConflict, () => true)
    const statusConflict = getDirectoryPickerStatus(tmpFile)
    assert.equal(statusConflict.legacyPatchUnsupported, true)
    assert.equal(statusConflict.legacyPatchConflict, true)
    assert.equal(statusConflict.runtimeActive, false)
    assert.equal(statusConflict.needsWarning, false)

    // 4. 一键清理旧补丁：成功移除补丁及注释，因当前进程 auto 仍处于禁用态故 restartRequired 为 true
    const cleaned = await callRoute({ enabled: false })
    assert.equal(cleaned.status, 200)
    assert.equal(cleaned.json.success, true)
    assert.equal(cleaned.json.changed, true)
    assert.equal(cleaned.json.directoryPicker.patchEnabled, false)
    assert.equal(cleaned.json.directoryPicker.patchPartial, false)
    assert.equal(cleaned.json.directoryPicker.restartRequired, true)
    const cleanedContent = readFileSync(tmpFile, 'utf8')
    assert.ok(!cleanedContent.includes('directory-picker'))
    assert.ok(!cleanedContent.includes('远程手机访问时固定使用应用内目录浏览器'))
    assert.ok(cleanedContent.includes('dsh-remote-mobile'))

    // 5. 新版下通过 trustedHosts 解析为 browse 且无旧补丁：完全正常绿灯
    const mockNewArchBrowseOk = {
      get(name) {
        if (name === 'directoryPicker') return { capability: () => ({ kind: 'browse' }) }
        if (name === 'loader') {
          return {
            entries: () => [
              { id: 'directory-picker', options: { name: '@deepseek-ai/dsh-host-directory-picker-auto' }, disabled: false },
              { id: 'ui-directory-picker-browse', options: { name: '@deepseek-ai/dsh-client-ui-directory-picker-browse' }, disabled: false },
              { id: 'ui-directory-picker-native', options: { name: '@deepseek-ai/dsh-client-ui-directory-picker-native' }, disabled: false },
            ],
          }
        }
        return undefined
      },
    }
    bindDirectoryPickerRuntime(mockNewArchBrowseOk, () => true)
    const statusOk = getDirectoryPickerStatus(tmpFile)
    assert.equal(statusOk.legacyPatchUnsupported, true)
    assert.equal(statusOk.legacyPatchConflict, false)
    assert.equal(statusOk.runtimeActive, true)
    assert.equal(statusOk.needsWarning, false)
    assert.equal(statusOk.restartRequired, false)

    bindDirectoryPickerRuntime(null, () => true)
    rmSync(tmpFile, { force: true })
  })
})
