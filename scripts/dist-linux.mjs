// Gera o AppImage para Linux a partir do Windows (npm run dist:linux).
// 1) electron-builder empacota o app para Linux (dist/linux-unpacked) e baixa o
//    runtime do AppImage para o cache; ele falha no fim porque o mksquashfs não
//    existe no Windows, o que é esperado.
// 2) scripts/build-appimage.py monta a imagem SquashFS e junta ao runtime.
import { execSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const cache = join(process.env.LOCALAPPDATA ?? '', 'electron-builder', 'Cache')

function findRuntime() {
  if (!existsSync(cache)) return null
  for (const dir of readdirSync(cache).filter((d) => d.startsWith('appimage-'))) {
    const base = join(cache, dir)
    for (const sub of readdirSync(base)) {
      const candidate = join(base, sub, 'runtime-x64')
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
    }
  }
  return null
}

execSync('npx electron-vite build', { stdio: 'inherit' })
const result = spawnSync('npx', ['electron-builder', '--linux', 'AppImage'], { stdio: 'inherit', shell: true })
if (result.status === 0) {
  console.log('AppImage gerado pelo próprio electron-builder (sistema com mksquashfs).')
  process.exit(0)
}
if (!existsSync('dist/linux-unpacked')) {
  console.error('O electron-builder não gerou dist/linux-unpacked.')
  process.exit(1)
}
const runtime = findRuntime()
if (!runtime) {
  console.error('Runtime do AppImage não encontrado no cache do electron-builder.')
  process.exit(1)
}
// Cópia local: alguns Pythons do Windows não enxergam o cache em %LOCALAPPDATA%.
copyFileSync(runtime, 'dist/.runtime-x64')
const out = `dist/Controle-Financeiro-${version}-x86_64.AppImage`
const py = spawnSync('python', ['scripts/build-appimage.py', 'dist/.runtime-x64', out], { stdio: 'inherit' })
rmSync('dist/.runtime-x64', { force: true })
rmSync('dist/builder-debug.yml', { force: true })
process.exit(py.status ?? 1)
