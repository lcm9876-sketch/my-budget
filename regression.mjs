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
  saveViewState, readNamuh, refreshNhProfit, nhReport, portfolioWithIsa,
  renderPortfolioIsa, renderPortfolio, renderGoalTab, holdingsReturn, manualQuotes,
  mockOrders(){
    brokerOrdersExpanded=true;
    sharedMeritzSnapshot={account:{reportCheckedAt:new Date().toISOString()}};
    refreshSharedMeritz=async()=>true;
  },
  clearMockOrders(){sharedMeritzSnapshot=null;brokerOrdersExpanded=false},
  refreshBrokerOrders, refreshLiveMeritzReport,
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
    setTimeout:(f,ms)=>[350,750].includes(ms)?setTimeout(f,0):1,clearTimeout(){},scrollTo(){},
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
      const partial={...a,ticker:'TEST',side:'매도',price:12,quantity:4,remaining:3};
      const full={...partial,filled:4,remaining:0,status:'체결'};
      const distinct=[{...full,sequence:2},{...partial,ticker:'OTHER'},{...full,side:'매수'},
        {...partial,account:3},{...partial,status:'취소 주문'}];
      const orderSet=t.uniqueOrders('namuh',[full,partial,{...partial,account:1},...distinct]);
      check(orderSet.length===1+distinct.length && orderSet[0].filled===4,'reverse cumulative fills, corrections, accounts');
      const meritzRow={...partial,account:undefined};
      check(t.uniqueOrders('meritz',[meritzRow,{...meritzRow,filled:2,remaining:2}])[0].filled===2,'single-account cumulative fills');
      check(t.uniqueOrders('namuh',[meritzRow,meritzRow]).length===2,'unknown account preserved');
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
      const cfg=t.getSupaConfig();
      const modes=[];
      let inflight=0,peak=0;
      window.fetch=async(url,init)=>{
        const {mode}=JSON.parse(init.body);
        modes.push(mode);peak=Math.max(peak,++inflight);
        await Promise.resolve();
        inflight--;
        return Response.json({ok:true});
      };
      await Promise.all(['balance','profit','orders'].map(m=>t.readNamuh(m,'mock',cfg,0,2026)));
      check(peak===1 && modes.join(',')==='balance,profit,orders','serialized NH inquiries');
      window.fetch=async()=>Response.json({ok:true,from:'20260101',to:'20261217',gain:3,rows:n.rows});
      await t.refreshNhProfit(true,2026);
      window.fetch=async()=>Response.json({ok:false,reason:'rate_limit',code:'IGW42902'},{status:502});
      await t.refreshNhProfit(true,2026);await t.refreshNamuh(true);
      check(t.nhReport(2026).data?.gain===3 && t.nhReport(2026).error.includes('한도') &&
        t.status.includes('이전') && t.status.includes('IGW42902'),'retain last good NH results on 502');
      window.fetch=async()=>Response.json({ok:true,from:'20260101',to:'20261218',gain:4,rows:[]});
      await t.refreshNhProfit(true,2026);
      check(t.nhReport(2026).data.gain===4 && !t.nhReport(2026).error,'recover after 502');
      t.mockOrders();
      let filled=1,reports=0;
      window.fetch=async(url,init)=>{
        const {mode}=JSON.parse(init.body);
        if(mode==='report') {
          reports++;
          return Response.json({mode,cloudSaved:true,sourceAt:'2025-01-01T00:00:00Z'});
        }
        return Response.json({ok:true,date:'20261217',orders:url.includes('namuh-read')?[]:
          [{...meritzRow,filled,remaining:4-filled}]});
      };
      await t.refreshLiveMeritzReport();
      await t.refreshBrokerOrders(true);
      check(reports===0,'reuse recent report without sales');
      filled=2;await t.refreshBrokerOrders(true);
      await t.refreshBrokerOrders(true);
      check(reports===1,'bypass fresh cache once after sale');
      t.clearMockOrders();
      const savedGoal=structuredClone(s.goal),base={holdings:[],evaluation:0,total:500,cash:{},linked:true};
      s.goal.manualPositions=[{account:'isa',qty:2,code:'654321',average:40}];
      const cash=t.manualInvestmentAmount('isaCash');
      const missing=t.portfolioWithIsa(base);
      check(missing.isa.partial && missing.holdings[0].valueWon===null &&
        !t.holdingsReturn(missing.holdings) && t.renderPortfolio(missing,null).includes('ISA 일부 시세 확인 중') &&
        t.renderGoalTab().includes('잠정'),'ISA missing price does not imply loss or complete total');
      s.goal.manualInvestments.isaBalance=20000;
      const entered=t.portfolioWithIsa(base);
      check(entered.total===20500 && !entered.isa.partial && entered.isa.remainder===20000-cash,'entered ISA total includes cash once');
      t.manualQuotes.set('654321',{price:50});
      const quoted=t.portfolioWithIsa(base);
      check(quoted.total===base.total+cash+100 && t.holdingsReturn(quoted.holdings).profit===20 && !quoted.isa.partial,'ISA quote recovery');
      t.manualQuotes.clear();s.goal=savedGoal;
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
    })()`,env);
}
{
  const key='smart_finance_dashboard_v1';
  const revision='smart_finance_cloud_revision_v1';
  const before=localStorage.getItem(key);
  const other=load();
  other.state.activeTab='stocks';other.saveViewState();
  env.check(localStorage.getItem(key)===before,'navigation cannot rewrite ledger');
  t.state.transactions[0].title='local change';
  env.check(t.saveState(),'edit survives other tab navigation');
  env.check(!other.saveState(),'real conflicting edit rejected');
  t=load();
  const original=Storage.prototype.setItem;
  Storage.prototype.setItem=function(k,v){if(k===revision)throw Error('quota');original.call(this,k,v)};
  t.state.transactions[0].title='offline edit';
  env.check(t.saveState() && t.msg.includes('상태 저장 실패'),'warn on failed revision write');
  Storage.prototype.setItem=original;
  t=load();
  let active=0;
  env.fetch=async()=>{active++;throw Error('unexpected request')};
  await t.syncBudgetCloud(t.getSupaConfig(),'load',false);
  env.check(!active && t.msg.includes('덮어쓰기') && t.state.transactions[0].title==='offline edit',
    'untracked edit protected after reload');
  env.check(!('_localEditId' in t.state),'device marker excluded from cloud data');
  env.t=t;
  await runInNewContext(`(async()=>{
      const key='smart_finance_dashboard_v1';
      localStorage.setItem(key,'broken');
      check(!t.saveState() && localStorage.getItem(key)==='broken','stale tab');
    })()`,env);
}
t=load();
if(t.saveState() || localStorage.getItem('smart_finance_dashboard_v1')!=='broken')throw Error('corrupt storage');
console.log('PASS corrupt storage');
