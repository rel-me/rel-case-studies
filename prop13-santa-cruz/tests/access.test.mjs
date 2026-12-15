import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createWorker} from '../lib/worker.js';
import snapshot from './fixtures/snapshot.mjs';
const worker=createWorker(snapshot);
import {createApi} from '../lib/api.js';

const api=createApi(snapshot),BASE='https://rel.me/case-studies/prop13-santa-cruz';
const allowed={STUDY_RATE_LIMITER:{limit:async()=>({success:true})}};

test('bulk files are absent from assets and every former download route is blocked',async()=>{
  for(const file of ['data.json','data.csv'])assert.equal(fs.existsSync(new URL('../public/'+file,import.meta.url)),false);
  for(const path of ['/data.json','/data.csv','/data/data.json','/data/data.csv','/api/export','/api/data','/worker.js','/lib/api.js']){
    const response=await worker.fetch(new Request(BASE+path),allowed);assert.equal(response.status,404,path);
  }
  const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  assert.doesNotMatch(html,/\bdownload\s*[=>]|Download CSV|Download filtered|Data and metadata \(JSON\)/);
  const client=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
  assert.doesNotMatch(client,/data\.json|data\.csv|data\.records|downloadView/);
});

test('record pages are capped on the server with non-overlapping pagination',async()=>{
  const first=api('/api/records',new URLSearchParams({view:'assessment',page:'1'}));
  const second=api('/api/records',new URLSearchParams({view:'assessment',page:'2'}));
  assert.equal(first.records.length,25);assert.equal(second.records.length,25);
  assert.equal(first.page_size,25);assert.equal(first.records.some(r=>second.records.some(s=>s.record_id===r.record_id)),false);
  const dougmar=api('/api/records',new URLSearchParams({view:'assessment',q:'dougmar',location:'outside'}));
  assert.ok(dougmar.total>25);assert.equal(dougmar.records.length,25);
  for(const query of ['limit=1000','limit=all','limit=0','page=-1','page=Infinity','limit=25&limit=1000']){
    const response=await worker.fetch(new Request(BASE+'/api/records?'+query),allowed);assert.equal(response.status,400,query);
  }
});

test('summary contains coverage metadata but no bill or payment data',()=>{
  const result=api('/api/summary',new URLSearchParams());assert.equal(result.records,undefined);assert.equal(result.tax_chart,undefined);assert.equal(result.histogram,undefined);
  assert.equal(Object.keys(result.metadata).some(key=>/paid|installment|annual_tax|payment|bill/i.test(key)),false);
});

test('summary sums and counts properties with both values across pages',()=>{
  const partialRecords=[{assessed_value:42},{estimated_value:73},{assessed_value:15,estimated_value:0}];
  const records=[...snapshot.records,...partialRecords.map(record=>({...record,in_santa_cruz_city:true}))];
  const result=createApi({metadata:{},records})('/api/summary',new URLSearchParams());
  assert.deepEqual(result.totals,{assessed_value:17580000,estimated_value:83160000,matched_count:80});
});

test('map serves bounded aggregates or at most 25 sparse property points',()=>{
  const params=new URLSearchParams({view:'assessment',bbox:'-122.4,36.7,-121.5,37.4',zoom:'10'});
  const broad=api('/api/map',params);assert.equal(broad.points.length,0);assert.ok(broad.clusters.length<=64);assert.equal(broad.clusters.reduce((sum,c)=>sum+c.count,0),broad.visible);
  assert.ok(broad.clusters.every(c=>!('address' in c)&&!('record_id' in c)));
  params.set('zoom','19');const close=api('/api/map',params);assert.equal(close.points.length,25);assert.equal(close.truncated,true);
  assert.deepEqual(Object.keys(close.points[0]).sort(),['band','gap','latitude','longitude','record_id']);
});

test('map cluster averages exclude properties without comparisons',()=>{
  const records=Array.from({length:26},(_,index)=>({
    record_id:String(index),estimated_value:100,assessed_value:[10,70,130,190][index]??null,
    in_santa_cruz_city:true,latitude:36.98,longitude:-122.03
  }));
  const clustered=createApi({metadata:{},records})('/api/map',
    new URLSearchParams({bbox:'-122.4,36.7,-121.5,37.4',zoom:'10'}));
  assert.equal(clustered.clusters.length,1);
  assert.equal(clustered.clusters[0].count,26);
  assert.ok(Math.abs(clustered.clusters[0].gap-.6)<1e-10);
});

test('neighborhood selections filter both views and preserve an empty selection', async()=>{
  const records=[
    {city:'Santa Cruz',postal_code:'95062',in_santa_cruz_city:true},
    {city:'Santa Cruz',postal_code:'95062',in_santa_cruz_city:false},
    {city:'Santa Cruz',postal_code:'95062',municipality:'City of Capitola',in_santa_cruz_city:false},
    {city:'SOQUEL',postal_code:'95073'},
    {city:'Aptos',postal_code:'95003'},
    {city:'Santa Cruz',postal_code:'95060',in_santa_cruz_city:false}
  ].map((record,index)=>({...record,record_id:String(index).repeat(14),
                          estimated_value:900000,assessed_value:400000,latitude:36.98,longitude:-121.95}));
  const neighborhoods=createApi({metadata:{},records});
  const {areas, metadata, totals}=neighborhoods('/api/summary',new URLSearchParams());
  const defaults=areas.filter(area=>area.selected).map(area=>area.id);
  assert.deepEqual(defaults,['santa-cruz-city','live-oak','capitola','soquel']);
  assert.deepEqual(areas.map(area=>area.id),[...defaults,'other-santa-cruz']);
  assert.equal(metadata.total_records,5);
  assert.equal(metadata.with_estimate,5);
  assert.deepEqual(totals,{estimated_value:4500000,assessed_value:2000000,matched_count:5});
  const params=new URLSearchParams({bbox:'-122.4,36.7,-121.5,37.4',zoom:'19'});
  for(const [selection,indices] of [[null,[0,1,2,3,5]],[defaults.join(','),[0,1,2,3]],['capitola,soquel',[2,3]],['aptos',[]],['soquel,aptos',[3]],['',[]]]){
    if(selection !== null) params.set('areas',selection);
    assert.deepEqual(neighborhoods('/api/records',params).records.map(record=>Number(record.record_id[0])),indices);
    assert.deepEqual(neighborhoods('/api/map',params).points.map(point=>Number(point.record_id[0])),indices);
  }
  params.set('areas','live-oak,capitola');
  params.set('q','95062');
  assert.equal(neighborhoods('/api/records',params).total,2);
  const limitedWorker=createWorker({metadata:{},records});
  assert.equal((await limitedWorker.fetch(new Request(BASE+'/api/record?id='+records[4].record_id),allowed)).status,404);
  const invalid=await worker.fetch(new Request(BASE+'/api/records?areas=elsewhere'),allowed);
  assert.equal(invalid.status,400);
});

test('single-record details, no-store responses and request throttling are enforced',async()=>{
  const id=snapshot.records[0].record_id;
  const record=await worker.fetch(new Request(BASE+'/api/record?id='+id),allowed);assert.equal(record.status,200);assert.equal((await record.json()).record_id,id);assert.match(record.headers.get('Cache-Control'),/no-store/);
  const denied={STUDY_RATE_LIMITER:{limit:async()=>({success:false})}};
  const response=await worker.fetch(new Request(BASE+'/api/records'),denied);assert.equal(response.status,429);assert.equal(response.headers.get('Retry-After'),'60');
  assert.equal((await worker.fetch(new Request(BASE+'/api/records'),{})).status,503);
  assert.equal((await worker.fetch(new Request(BASE+'/api/record?id=bad'),allowed)).status,400);
});

test('every table column sorts in both directions with missing values last',async()=>{
  const sortable=createApi({metadata:{},records:[
    {record_id:'a',address:'10 Main',estimated_value:200,assessed_value:150},
    {record_id:'b',address:'2 Main',estimated_value:100,assessed_value:25},
    {record_id:'c',address:'30 Main',estimated_value:null,assessed_value:100},
    {record_id:'d',address:'40 Main',estimated_value:300,assessed_value:null}
  ].map(record=>({...record,in_santa_cruz_city:true}))});
  const expected={
    address:['bacd','dcab'],estimate:['badc','dabc'],assessment:['bcad','acbd'],
    'assessment-gap':['abcd','bacd'],'assessment-percent-gap':['abcd','bacd']
  };
  for(const [sort,[asc,desc]] of Object.entries(expected)){
    for(const [direction,ids] of [['asc',asc],['desc',desc]]){
      const page=sortable('/api/records',new URLSearchParams({sort,direction}));
      assert.equal(page.records.map(record=>record.record_id).join(''),ids,sort+' '+direction);
    }
  }
  const invalid=await worker.fetch(new Request(BASE+'/api/records?direction=sideways'),allowed);
  assert.equal(invalid.status,400);
});


test('property browsing exposes only the two requested values',()=>{
  const records=[
    {record_id:'aaaaaaaaaaaaaa',address:'1 Example',parcel_number:'00114135',estimated_value:1000000,assessed_value:200000,annual_tax:3000,annual_paid:3000,assessment_gap:800000,benchmark_gap:7000,assessment_ratio:.2,effective_tax_rate:.003,latitude:36.98,longitude:-122.03},
    {record_id:'bbbbbbbbbbbbbb',address:'2 Example',estimated_value:900000,assessed_value:300000,annual_tax:null,annual_paid:null,assessment_gap:600000,benchmark_gap:null,assessment_ratio:1/3,effective_tax_rate:null,latitude:36.981,longitude:-122.031},
    {record_id:'cccccccccccccc',address:'3 Example',estimated_value:800000,assessed_value:null,annual_tax:5000,annual_paid:null,assessment_gap:null,benchmark_gap:3000,assessment_ratio:null,effective_tax_rate:.00625,latitude:36.982,longitude:-122.032}
  ];
  const combined=createApi({metadata:{},records:records.map(record=>({...record,in_santa_cruz_city:true}))});
  const page=combined('/api/records',new URLSearchParams({view:'all',sort:'assessment-gap'}));
  assert.equal(page.total,3);assert.equal(new Set(page.records.map(r=>r.record_id)).size,3);
  assert.deepEqual(page.records.map(r=>r.address),['1 Example','2 Example','3 Example']);
  assert.equal(page.records[0].estimated_value,1000000);assert.equal(page.records[0].assessed_value,200000);
  assert.equal(page.records[0].parcel_number,'00114135');
  assert.equal(Object.keys(page.records[0]).some(key=>/paid|installment|annual_tax|payment|bill/i.test(key)),false);
  const params=new URLSearchParams({view:'all',bbox:'-122.04,36.97,-122.02,36.99',zoom:'19',color:'assessment'});
  const assessmentMap=combined('/api/map',params);
  assert.equal(assessmentMap.points.length,3);
  assert.equal(assessmentMap.points.find(r=>r.record_id===records[1].record_id).gap,2/3);
  assert.equal(assessmentMap.points.find(r=>r.record_id===records[2].record_id).gap,null);
  assert.equal(assessmentMap.points.find(r=>r.record_id===records[1].record_id).band,'medium');
  assert.equal(assessmentMap.points.find(r=>r.record_id===records[2].record_id).band,'missing');
  const detail=combined('/api/record',new URLSearchParams({id:assessmentMap.points[0].record_id}));
  assert.equal(detail.parcel_number,'00114135');
  assert.ok(assessmentMap.points.every(point=>!('parcel_number' in point)));
  assert.equal(detail.assessed_value,200000);assert.equal(detail.estimated_value,1000000);
  assert.equal(Object.keys(detail).some(key=>/paid|installment|annual_tax|payment|bill/i.test(key)),false);
  const byPercent=combined('/api/records',new URLSearchParams({view:'all',sort:'assessment-percent-gap'}));
  assert.deepEqual(byPercent.records.map(r=>r.address),['1 Example','2 Example','3 Example']);
});
