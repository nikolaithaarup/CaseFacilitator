const {buildSync}=require('esbuild')
buildSync({entryPoints:['server/endpoint.ts'],platform:'node',bundle:true,format:'esm',target:'node22',
  outfile:'api/_lib/workflow.mjs',packages:'external'})
