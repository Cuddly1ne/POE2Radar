// Run from any directory: node tests/MarketAndAtlas/DashboardAppearanceSmoke.cjs
// Exercises appearance wiring without a game, server, browser or npm dependencies.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../../src/POE2Radar.Overlay/Web/DashboardHtml.cs'), 'utf8');
const page = source.match(/public const string Page = """\r?\n([\s\S]*?)\r?\n""";/)[1];
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];
const appearance = script.split('/* ── dashboard appearance ── */')[1]
  .split('/* ── polling (left rail vitals/zone/census) ── */')[0];
const key = 'poe2radar.dashboard-appearance.v2';
const previousKey = 'poe2radar.dashboard-appearance.v1';
const themeIds=['original','cyberpunk','crimson','royal-purple','emerald','solar-flare','glacier'];
const defaults = {theme:'original',accent:null,text:'100',density:'comfortable',width:'wide'};

function mount(storage = new Map(), denyStorage = false){
  const control = dataset => ({
    dataset, value:'', textContent:'', handlers:{}, attributes:{},
    addEventListener(event, handler){ this.handlers[event]=handler; },
    setAttribute(name, value){ this.attributes[name]=value; }
  });
  const inputs=Object.keys(defaults).filter(k=>k!=='theme').map(appearance=>control({appearance}));
  const themes=themeIds.map(value=>({...control({}),value,checked:false}));
  const swatches=['#ecca7e','#38c5a3'].map(accent=>control({accent}));
  const reset=control({}), status=control({}), accentDefault=control({});
  const css=new Map();
  const root={dataset:{},style:{
    setProperty(name,value){ css.set(name,String(value)); },
    removeProperty(name){ css.delete(name); }
  }};
  const localStorage={
    getItem(k){ if(denyStorage) throw Error('blocked'); return storage.get(k)??null; },
    setItem(k,v){ if(denyStorage) throw Error('blocked'); storage.set(k,v); },
    removeItem(k){ if(denyStorage) throw Error('blocked'); storage.delete(k); }
  };
  const context={
    document:{documentElement:root},localStorage,
    getComputedStyle:()=>({getPropertyValue:()=> '#38245a'}),
    $: selector=>({'#appearanceStatus':status,'#appearanceReset':reset,'#appearanceAccentDefault':accentDefault})[selector],
    $$: selector=>({'[data-appearance]':inputs,'.appearance [data-accent]':swatches,'input[name=appearanceTheme]':themes})[selector]
  };
  vm.runInNewContext(appearance+'\nwireAppearance();',context);
  const change=(field,value)=>{
    if(field==='theme'){
      const el=themes.find(t=>t.value===value);
      themes.forEach(t=>{ t.checked=t===el; }); el.handlers.change(); return;
    }
    const input=inputs.find(el=>el.dataset.appearance===field);
    input.value=value; input.handlers.change();
  };
  return {storage,root,css,status,reset,swatches,inputs,themes,accentDefault,change};
}

test('full dashboard JS parses and all original tabs remain present',()=>{
  assert.doesNotThrow(()=>new vm.Script(script));
  for(const tab of ['filters','landmarks','atlas','expedition','value','settings','appearance']){
    assert.equal(page.split('data-tab="'+tab+'"').length,2);
    assert.equal(page.split('data-view="'+tab+'"').length,2);
  }
  for(const field of Object.keys(defaults).filter(k=>k!=='theme')) assert.equal(page.split('data-appearance="'+field+'"').length,2);
  assert.match(script,/wireAppearance\(\); wireSettings\(\)/);
  assert.doesNotMatch(appearance,/\bfetch\s*\(|XMLHttpRequest|\/api\//);
});

test('default appearance and reset leave semantic color variables untouched',()=>{
  const ui=mount();
  assert.deepEqual(ui.root.dataset,{theme:'original',text:'100',density:'comfortable',width:'wide'});
  assert.equal(ui.css.get('--ui-scale'),'1');
  assert.equal(ui.css.has('--ui-accent'),false);
  assert.equal(ui.swatches[0].attributes['aria-pressed'],'true');
  assert.equal(ui.storage.size,0);
  ui.change('theme','cyberpunk');
  ui.swatches[1].handlers.click();
  ui.reset.handlers.click();
  assert.equal(ui.storage.size,0);
  assert.equal(ui.root.dataset.theme,'original');
  assert.equal(ui.css.has('--ui-accent'),false);
  assert.equal(ui.css.get('--ui-scale'),'1');
});

test('all preferences are persisted and restored',()=>{
  const ui=mount();
  ui.change('theme','royal-purple');
  ui.change('text','150');
  ui.change('density','compact');
  ui.change('width','centered');
  ui.swatches[1].handlers.click();
  assert.deepEqual(JSON.parse(ui.storage.get(key)),{theme:'royal-purple',accent:'#38c5a3',text:'150',density:'compact',width:'centered'});
  const reload=mount(ui.storage);
  assert.equal(reload.root.dataset.theme,'royal-purple');
  assert.equal(reload.root.dataset.width,'centered');
  assert.equal(reload.css.get('--ui-scale'),'1.5');
  assert.equal(reload.css.get('--ui-accent'),'#38c5a3');
  assert.equal(reload.swatches[1].attributes['aria-pressed'],'true');
  assert.equal(reload.inputs.find(el=>el.dataset.appearance==='accent').value,'#38c5a3');
});

test('unrecognized or tampered values are ignored',()=>{
  const ui=mount(new Map([[key,JSON.stringify({theme:'bad',accent:'url(https://example.invalid)',text:'999',density:'bad',width:'bad',other:'ignored'})]]));
  assert.deepEqual(ui.root.dataset,{theme:'original',text:'100',density:'comfortable',width:'wide'});
  assert.equal(ui.css.has('--ui-accent'),false);
  ui.change('accent','#AABBCC');
  assert.equal(JSON.parse(ui.storage.get(key)).accent,'#aabbcc');
  ui.change('accent','red');
  assert.equal(JSON.parse(ui.storage.get(key)).accent,defaults.accent);
});

test('malformed storage and blocked storage do not prevent session changes',()=>{
  const broken=mount(new Map([[key,'{not json']]));
  assert.match(broken.status.textContent,/Could not load/);
  assert.equal(broken.root.dataset.theme,'original');
  const denied=mount(new Map(),true);
  denied.change('theme','crimson');
  assert.equal(denied.root.dataset.theme,'crimson');
  assert.match(denied.status.textContent,/storage unavailable/);
  denied.reset.handlers.click();
  assert.equal(denied.root.dataset.theme,'original');
  assert.match(denied.status.textContent,/storage unavailable/);
});

test('appearance controls have labels and the reset status is announced',()=>{
  for(const name of ['Accent','Text','Density','Width']){
    assert.ok(page.includes('id="appearance'+name+'"'));
    assert.ok(page.includes('for="appearance'+name+'"'));
  }
  assert.match(page,/id="appearanceStatus" role="status" aria-live="polite"/);
  assert.match(page,/role="radiogroup" aria-labelledby="appearanceThemeLabel"/);
  for(const theme of themeIds) assert.ok(page.includes('name="appearanceTheme" value="'+theme+'"'));
});

test('appearance navigation uses the existing tab handler without loading game settings',()=>{
  const handler=script.split('/* ── tabs ── */')[1].split('/* ── dashboard appearance ── */')[0];
  const names=['filters','landmarks','atlas','expedition','value','settings','appearance'];
  const tabs=names.map(tab=>({dataset:{tab},classList:{toggle(){}}}));
  const views=names.map(view=>({dataset:{view},hidden:view!=='filters'}));
  let settingsLoads=0;
  const context={activeTab:'filters', $$: selector=>selector==='.tab'?tabs:views,
    loadSettings:()=>settingsLoads++, loadFilters:()=>{}};
  vm.runInNewContext(handler,context);
  tabs.at(-1).onclick();
  assert.equal(context.activeTab,'appearance');
  assert.deepEqual(views.filter(v=>!v.hidden).map(v=>v.dataset.view),['appearance']);
  assert.equal(settingsLoads,0);
  tabs.find(t=>t.dataset.tab==='settings').onclick();
  assert.equal(settingsLoads,1);
  assert.deepEqual(views.filter(v=>!v.hidden).map(v=>v.dataset.view),['settings']);
});

test('theme selection applies its own accent, custom colors can be reset',()=>{
  const ui=mount();
  ui.change('accent','#38c5a3');
  assert.equal(ui.root.dataset.customAccent,'');
  ui.change('theme','cyberpunk');
  assert.equal(ui.css.has('--ui-accent'),false);
  assert.equal(ui.inputs.find(e=>e.dataset.appearance==='accent').value,'#00d9ff');
  assert.equal(ui.themes.find(t=>t.value==='cyberpunk').checked,true);
  ui.change('accent','#000000');
  assert.notEqual(ui.css.get('--ui-accent'),'#000000');
  ui.accentDefault.handlers.click();
  assert.equal(ui.css.has('--ui-accent'),false);
  assert.equal(JSON.parse(ui.storage.get(key)).accent,null);
});
test('R2 preferences migrate, custom accent persists, reset clears both versions',()=>{
  const storage=new Map([[previousKey,JSON.stringify({theme:'amethyst',accent:'#38c5a3',text:'130',density:'compact',width:'centered'})]]);
  const ui=mount(storage);
  assert.equal(ui.root.dataset.theme,'royal-purple');
  assert.equal(ui.css.get('--ui-accent'),'#38c5a3');
  assert.equal(ui.css.get('--ui-scale'),'1.3');
  ui.reset.handlers.click();
  assert.equal(storage.has(previousKey),false);
  assert.equal(storage.has(key),false);
  assert.equal(mount(storage).root.dataset.theme,'original');
});
test('new theme palettes pair readable text and accents with dark panels',()=>{
  const luminance=hex=>{
    const rgb=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
  };
  for(const theme of themeIds.slice(1)){
    const block=page.split(':root[data-theme="'+theme+'"], .theme-option[data-theme="'+theme+'"]{')[1].split('}')[0];
    const color=key=>block.match(new RegExp('--'+key+':(#[0-9a-f]{6})'))[1];
    for(const key of ['ink','ink-dim','ink-faint','theme-accent']){
      for(const panel of ['panel','panel2']){
        assert.ok((luminance(color(key))+.05)/(luminance(color(panel))+.05)>=4.5,theme+' '+key+' on '+panel);
      }
    }
    assert.equal(block.includes('--rare:'),false);
    assert.equal(block.includes('--blood:'),false);
    // A preset must match the CSS preview and the saved-control value.
    assert.ok(appearance.includes("'"+color('theme-accent')+"'"));
  }
});
