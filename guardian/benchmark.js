const {performance}=require('node:perf_hooks');
function summarize(rows){
  const counts={useful:0,incorrect:0,none:0};
  const deltas=[];
  for(const {manual,guardian,rating} of rows){
    if(![manual,guardian].every(n=>Number.isFinite(n)&&n>0)||!Object.hasOwn(counts,rating)) throw Error('Invalid trial');
    counts[rating]++;
    deltas.push(manual-guardian);
  }
  deltas.sort((a,b)=>a-b);
  const i=Math.floor(deltas.length/2);
  return {...counts,pairs:deltas.length,medianSecondsSaved:deltas.length?(deltas[i]+deltas[Math.floor((deltas.length-1)/2)])/2:null};
}
module.exports={summarize};
if(require.main===module){
  const io=require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout});
  async function run(){
    const rows=[];
    do{
      const row={};
      for(const mode of rows.length%2?['guardian','manual']:['manual','guardian']){
        await io.question('Press Enter to start '+mode+' lookup.');
        const start=performance.now();
        await io.question('Press Enter when the correct incident is verified.');
        row[mode]=(performance.now()-start)/1000;
      }
      do{row.rating=(await io.question('Guardian warning (useful/incorrect/none): ')).trim();}
      while(!['useful','incorrect','none'].includes(row.rating));
      rows.push(row);
      console.table(summarize(rows));
    }while((await io.question('Another pair? [y/N] ')).trim().toLowerCase()==='y');
  }
  run().finally(()=>io.close());
}