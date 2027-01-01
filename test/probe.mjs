import * as N from '../nav.js'; import fs from 'node:fs'; fs.mkdirSync('bilder',{recursive:true}); const out=[];
const R='https://valhalla1.openstreetmap.de';
for (const [a,b] of [[[7.6163,51.95],[7.4593,51.5178]],[[7.4593,51.5178],[6.96,50.94]]]) { try {
 const j=await (await fetch(R+'/route?json='+encodeURIComponent(JSON.stringify(N.routeRequest(a,null,b,{},0))))).json(); const r=N.parseRoutes(j)[0];
 for (const m of j.trip.legs[0].maneuvers) out.push([m.type,m.length,JSON.stringify(m.sign??''),m.verbal_pre_transition_instruction].join(' | '));
 for (const m of r.man.filter(m=>m.exit||m.toward)) { const von=Math.max(0,m.along-3000), s=r.line.slice(von,m.along+60);
  const t=await (await fetch(R+'/trace_attributes',{method:'POST',body:JSON.stringify({shape:s.map(([lon,lat])=>({lat,lon})),costing:'auto',shape_match:'walk_or_snap',filters:{attributes:['edge.road_class','edge.use','edge.sign.exit_number','edge.begin_shape_index','edge.end_shape_index','edge.lane_count','shape','node.type','node.intersecting_edge.use','node.intersecting_edge.driveability','node.intersecting_edge.road_class','node.intersecting_edge.begin_heading'],action:'include'}})})).json();
  out.push('--- '+m.along+' '+m.exit+' '+m.toward+' '+m.street, t.error??''); const p=N.decode(t.shape),c=[0]; for(let i=1;i<p.length;i++)c.push(c[i-1]+N.dist(p[i-1],p[i]));
  out.push('len '+c.at(-1)); for (const e of t.edges??[]) { const x=e.end_node?.intersecting_edges; if (x||e===t.edges.at(-1)) out.push(Math.round(c[e.end_shape_index])+' '+JSON.stringify(e)); } }
 } catch(e){out.push(e.stack)} }
fs.writeFileSync('bilder/log.txt',out.join('\n'));
