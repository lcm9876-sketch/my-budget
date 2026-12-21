"""Run with Python Playwright and Chromium. No external requests or live accounts."""
from pathlib import Path
from playwright.sync_api import sync_playwright

source = Path('index.html').read_text(encoding='utf8')
marker = '// Initial render'
assert source.count(marker)==1
html = source.replace(marker, """window.testBudget = {
  get state(){return state}, saveState, openAccountTrade, groupedPositions,
  manualInvestmentAmount, syncBudgetCloud, getSupaConfig, setSupaConfig,
  rememberBudgetCloudRevision, budgetCloudTarget, uniqueOrders, reconcileProfit,
  onPositionChange, get timer(){return nhSaleTimer}, refreshNamuh,
  readNamuh, saveViewState, refreshNhProfit, nhReport, portfolioWithIsa, renderPortfolioIsa,
  get balance(){return namuhBalance}, get status(){return namuhStatus},
  mockLogin(){getBudgetAccessToken=async()=> 'test'}, render,
  get msg(){return budgetCloudMessage}
};
""")
with sync_playwright() as pw:
    browser=pw.chromium.launch()
    page=browser.new_page(viewport={'width':390,'height':844})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.route('**/*',lambda r:r.fulfill(content_type='text/html',body=html)
               if r.request.url=='https://test.invalid/' else r.abort())
    page.add_init_script("window.tailwind={};window.check=(x,m)=>{if(!x)throw Error(m)};")
    page.goto('https://test.invalid/')
    def run(code):
        page.evaluate("async()=>{const t=window.testBudget,s=t.state;"+code+"}")
        assert not errors,errors
    run("""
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
    """)
    page.reload()
    run("""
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
      const calls=[];
      let inflight=0,peak=0;
      window.fetch=async(url,o)=>{
        if(!url.includes('namuh-read'))return Response.json({quotes:[]});
        const {mode}=JSON.parse(o.body);
        calls.push(mode);
        peak=Math.max(peak,++inflight);
        await new Promise(resolve=>setTimeout(resolve,10));
        inflight--;
        return Response.json({ok:true});
      };
      await Promise.all(['balance','profit','orders'].map(m=>t.readNamuh(m,'mock',t.getSupaConfig(),0,2026)));
      check(peak===1 && calls.join(',')==='balance,profit,orders','overlapping NH reads');
      window.fetch=async()=>Response.json({ok:true,from:'20260101',to:'20261217',gain:3,rows:n.rows});
      await t.refreshNhProfit(true,2026);
      window.fetch=async()=>Response.json({ok:false,reason:'rate_limit',code:'IGW42902'},{status:502});
      await t.refreshNhProfit(true,2026);
      check(t.nhReport(2026).data?.gain===3 && t.nhReport(2026).error.includes('한도'),'NH 502');
      const prev=s.goal.manualPositions;
      s.goal.manualPositions=[{id:'mock',account:'isa',qty:2,code:'654321',average:40}];
      t.render();
      check(document.querySelector('.pf-isa').textContent.includes('시세 확인 중') &&
            document.querySelector('.pf-header').textContent.includes('확인된 금액만'),'ISA partial');
      s.goal.manualPositions=prev;
      s.activeTab='month';
      t.render();
    """)
    run("""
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
      const before=localStorage.getItem('smart_finance_dashboard_v1');
      t.state.activeTab='annual';t.saveViewState();
      check(localStorage.getItem('smart_finance_dashboard_v1')===before,'view storage');
    """)
    page.reload()
    run("""
      check(s.activeTab==='annual','view restored');
      const original=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k==='smart_finance_cloud_revision_v1')throw Error('quota');
        original.call(this,k,v);
      };
      s.transactions[0].title='offline';
      check(t.saveState() && t.msg.includes('상태 저장 실패'),'revision error');
      Storage.prototype.setItem=original;
    """)
    page.reload()
    run("""
      let calls=0;
      window.fetch=async()=>{calls++;throw Error('unexpected')};
      await t.syncBudgetCloud(t.getSupaConfig(),'load',false);
      check(!calls && s.transactions[0].title==='offline' && t.msg.includes('덮어쓰기'),'protect pending edits');
      const key='smart_finance_dashboard_v1';
      localStorage.setItem(key,'broken');
      check(!t.saveState() && localStorage.getItem(key)==='broken','stale tab');
    """)
    page.reload()
    run("check(!t.saveState() && localStorage.getItem('smart_finance_dashboard_v1')==='broken','corrupt storage')")
    browser.close()
    print('PASS: offline budget, backup and broker regression checks')
