// Offline integration checks. No external connections or user data.
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
const source=readFileSync('index.html','utf8').split('<script>')[1].split('</script>')[0];
const expose=`window.testBudget = {
  get state(){return state}, saveState, openAccountTrade, groupedPositions,
  manualInvestmentAmount, syncBudgetCloud, getSupaConfig, setSupaConfig,
  rememberBudgetCloudRevision, budgetCloudTarget, uniqueOrders, reconcileProfit,
  onPositionChange, get timer(){return nhSaleTimer}, refreshNamuh,
  get balance(){return namuhBalance}, get status(){return namuhStatus},
  mockLogin(){getBudgetAccessToken=async()=> 'test'}, render,
  get msg(){return budgetCloudMessage}
};
`;
class Storage {
  data=new Map();
  getItem(k){return this.data.get(k)??null}
  setItem(k,v){this.data.set(k,String(v))}
  removeItem(k){this.data.delete(k)}
}
const localStorage=new Storage();
let env;
function load(){
  const nodes=new Map();
  function element(id){
    if(!nodes.has(id))nodes.set(id,{
      value:id==='fees'?'0':id==='date'?'2026-12-17':'',dataset:{},style:{},
      classList:{add(){},remove(){},toggle(){},contains:k=>k==='hidden'},
      addEventListener(){},querySelectorAll:()=>[],querySelector:element,
      elements:{namedItem:element},dispatchEvent(){this.oninput?.()},
      requestSubmit(){this.onsubmit({preventDefault(){}})}
    });
    return nodes.get(id);
  }
  env={Storage,localStorage,crypto:webcrypto,URL,URLSearchParams,Event,Response,AbortController,AbortSignal,
    navigator:{onLine:true},location:{search:''},document:{hidden:false,addEventListener(){},
      querySelectorAll:()=>[],getElementById:element,querySelector:q=>element(q.slice(1))},
    addEventListener(){},requestAnimationFrame:()=>1,cancelAnimationFrame(){},
    setTimeout:(f,ms)=>ms===750?setTimeout(f,0):1,clearTimeout(){},scrollTo(){},
    structuredClone,fetch:async()=>{throw Error('Unexpected request')},
    check(x,m){if(!x)throw Error(m);console.log('PASS',m)}};
  env.window=env;
  const init=source.replace('// Initial render', expose+'render();return;');
  runInNewContext(init,env);
  return env.testBudget;
}
let t=load();

{
  env.t=t;env.s=t.state;
  await runInNewContext(`(async()=>{

      for(const tab of ['month','annual','stocks','tax','goal','month']){
        s.activeTab=tab;t.render();
      }
      s.goal.manualInvestments={isaCash:10000,retirementCash:20000};
      s.isaOpening={id:'a',deposit:2000,at:'2026-01-01T00:00:00'};
      s.isaCashIncluded=['a'];
      s.transactions=[{id:'b',date:'2026-02-02',type:'saving',title:'ISA',amount:500,
        realbyte:{sourceType:'transfer',account:'cash',destination:'ISA'}}];
      check(t.saveState(true),'initial save');
      check(t.manualInvestmentAmount('isaCash')===10500,'deposit');
      window.trade=(account,side,id)=>{
        t.openAccountTrade(id,side);
        const f=document.getElementById('account-trade');
        for(const [k,v] of Object.entries({account,code:'000001',qty:'2',price:'1000',fees:'10'}))
          f.elements.namedItem(k).value=v;
        f.dispatchEvent(new Event('input'));
        check(!f.querySelector('[type=submit]').disabled,'form');
        f.requestSubmit();
      };
      const orig=Storage.prototype.setItem;
      Storage.prototype.setItem=()=>{throw Error('quota')};
      trade('isa','buy');
      check(t.manualInvestmentAmount('isaCash')===10500 && !t.state.goal.accountTrades?.length,'rollback');
      check(document.querySelector('#toast').textContent.includes('실패'),'error feedback');
      Storage.prototype.setItem=orig;
      document.querySelector('#account-trade').requestSubmit();
      check(t.manualInvestmentAmount('isaCash')===8490,'buy once');
      trade('retirement','buy');
      check(t.groupedPositions().length===2,'separate accounts');
      trade('isa','sell',t.groupedPositions().find(x=>x.account==='isa').id);
      check(t.manualInvestmentAmount('isaCash')===10480,'sell');
    })()`,env);
}
t=load();
{
  env.t=t;env.s=t.state;
  await runInNewContext(`(async()=>{
      check(t.manualInvestmentAmount('isaCash')===10480 && s.goal.accountTrades.length===3,'reload');
      const a={account:2,date:'20261217',sequence:1,filled:1};
      check(t.uniqueOrders('namuh',[a,{...a},{...a,account:1},{...a,filled:2}]).length===2,'orders');
      const date='2026-12-17',m={to:date,gain:2},n={gain:3,rows:[{date,realizedPl:3}]};
      s.stockTrades=[{id:'meritz_foreign_pl_1',date,realizedPl:2}];
      check(!t.reconcileProfit(2026,m,n,date),'match');
      check(t.reconcileProfit(2026,m,n,'2026-12-16'),'period');
      check(t.reconcileProfit(2026,m,{...n,gain:4},date),'total');
      s.stockTrades.push({...s.stockTrades[0]});
      check(t.reconcileProfit(2026,m,n,date),'duplicate');
      s.stockTrades=[];
      const snapshot=(a,b)=>({ok:true,failures:0,balances:[a,b].map((quantity,i)=>({number:i+2,holdings:[{ticker:'TEST',quantity}]}))});
      t.onPositionChange(snapshot(2,0),snapshot(0,2));
      check(!t.timer,'transfer');
      t.mockLogin();s.activeTab='stocks';
      let result=snapshot(2,0);
      window.fetch=async()=>Response.json(result);
      await t.refreshNamuh(true);
      result={...snapshot(0,0),failures:1};
      await t.refreshNamuh(true);
      check(t.balance.balances[0].holdings[0].quantity===2 && t.status.includes('이전'),'partial balance');
      s.activeTab='month';
    })()`,env);
}

{
  env.t=t;env.s=t.state;
  await runInNewContext(`(async()=>{
      const cfg={url:'https://mock.invalid',syncId:'test',anonKey:'test',autoSync:false};
      t.setSupaConfig(cfg);
      const target=t.budgetCloudTarget(cfg);
      const rev=remoteAt=>t.rememberBudgetCloudRevision({target,remoteAt,pending:false});
      rev('v1');
      let calls=0,writes=0;
      const data=structuredClone(s);data.transactions[0].title='restored';
      window.fetch=async(url,o)=>{
        if(o.method){writes++;return Response.json([])}
        if(!calls++)return new Response('',{status:503});
        return Response.json([{id:'test',updated_at:'v2',data}]);
      };
      await t.syncBudgetCloud(cfg,'save',true);
      check(!writes && calls===2,'conflict and retry');
      await t.syncBudgetCloud(cfg,'load',true);
      check(t.state.transactions[0].title==='restored','restore');
      await t.syncBudgetCloud(cfg,'save',true);
      check(writes===1 && t.msg.includes('먼저'),'concurrent edit');
      window.fetch=async()=>Response.json([{id:'test',updated_at:'v3',data:{transactions:[]}}]);
      await t.syncBudgetCloud(cfg,'load',true);
      check(t.state.transactions[0].title==='restored','empty protection');
      const key='smart_finance_dashboard_v1';
      localStorage.setItem(key,'broken');
      check(!t.saveState() && localStorage.getItem(key)==='broken','stale tab');
    })()`,env);
}
t=load();
if(t.saveState() || localStorage.getItem('smart_finance_dashboard_v1')!=='broken')throw Error('corrupt storage');
console.log('PASS corrupt storage');
