import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url)), web=path.join(root,'src/features/ui/web')
try {process.loadEnvFile(path.join(root,'.env.local'))}catch{}
if(!process.env.QUORUM_OPENAI_API_KEY){console.error('Set QUORUM_OPENAI_API_KEY privately in ignored .env.local first.');process.exit(1)}
const directory=path.join(root,'.local/camera-preview')
await mkdir(directory,{recursive:true,mode:0o700})
await writeFile(path.join(directory,'connections.json'),JSON.stringify([{agentId:'gpt',provider:'codex',mode:'api-key',model:'gpt-6.1-terra',apiKey:process.env.QUORUM_OPENAI_API_KEY}]),{mode:0o600})
const env={...process.env,QUORUM_CAMERA_PREVIEW:'1',NEXT_PUBLIC_QUORUM_DESKTOP:'1',NEXT_PUBLIC_QUORUM_CAMERA_PREVIEW:'1',QUORUM_DESKTOP_DATA_DIR:directory,QUORUM_CAMERA_PORT:'4319',NEXT_TELEMETRY_DISABLED:'1'}
// The Next process does not need the environment key: its private registered connection owns it.
const uiEnv={...env};delete uiEnv.QUORUM_OPENAI_API_KEY
const camera=spawn(process.execPath,['scripts/camera-server.mjs'],{cwd:root,env,stdio:'inherit',windowsHide:true})
const ui=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port','4320'],{cwd:web,env:uiEnv,stdio:'inherit',windowsHide:true})
let closing=false
function close(code=0){if(closing)return;closing=true;camera.kill();ui.kill();process.exitCode=code}
for(const child of [camera,ui]){child.on('error',()=>close(1));child.on('exit',code=>{if(!closing)close(code||0)})}
process.on('SIGINT',()=>close());process.on('SIGTERM',()=>close())
console.log('Quorum camera-mode preview: http://127.0.0.1:4320 — choose Camera mode. No camera or paid requests start automatically. Stop other camera servers first. Combined preview allowances: $0.75 camera + $0.25 workspace. Planning can use API tokens; execution still requires approval.')

