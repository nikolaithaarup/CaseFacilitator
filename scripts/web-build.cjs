require('./gateway-build.cjs')
const {execFileSync}=require('node:child_process')
const preview=process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='review/cf-2027-simulation-workflow'
const synthetic=preview||(!process.env.VERCEL&&process.env.CF_BROWSER_TEST==='true')
if(synthetic){
  process.env.EXPO_PUBLIC_CF_REHEARSAL='true'
  process.env.EXPO_PUBLIC_USE_FIREBASE_EMULATORS='true'
}else delete process.env.EXPO_PUBLIC_CF_REHEARSAL
execFileSync('expo',['export','--platform','web','--max-workers','1','--output-dir','dist',...(synthetic?['--clear']:[])],{stdio:'inherit'})
