const fs = require('fs');
const path = require('path');

const filePath = 'C:\\magang\\dashboard\\raw\\Select Ni Compiled Database_PML_KNT_MAR_061026.csv';
const content = fs.readFileSync(filePath, 'utf8');
const lines = content.split(/\r?\n/).filter(l => l.trim());

console.log('=== Header (first line) ===');
console.log(lines[0]);

console.log('\n=== Sample row 2 ===');
console.log(lines[1]);

const header = lines[0].split(',').map((h, i) => {
  const clean = h.replace(/"/g, '').trim();
  return { idx: i, name: clean };
});

console.log('\n=== Kolom yang relevan ===');
header.filter(c => c.name.match(/PROJECT|HOLEID|DEPTH|TOTAL|METER|METER_DEPTH|Total_Depth/i)).forEach(c => {
  console.log(`  [${c.idx}] ${c.name}`);
});

// Coba parse dengan kolom umum
const projCol = header.find(c => c.name.match(/PROJECT/i));
const holeCol = header.find(c => c.name.match(/HOLEID|HOLE_ID/i));
const depthCol = header.find(c => c.name.match(/DEPTH|Total_Depth|TOTAL_DEPTH/i));

console.log('\n=== Mapping ===');
console.log(`PROJECT: [${projCol?.idx}] ${projCol?.name}`);
console.log(`HOLEID: [${holeCol?.idx}] ${holeCol?.name}`);
console.log(`DEPTH: [${depthCol?.idx}] ${depthCol?.name}`);

if (projCol && holeCol && depthCol) {
  const holes = {};
  for (let i = 1; i < Math.min(lines.length, 1000); i++) {
    const cols = lines[i].split(',');
    const proj = cols[projCol.idx]?.replace(/"/g, '').trim();
    const holeid = cols[holeCol.idx]?.replace(/"/g, '').trim();
    const depth = parseFloat(cols[depthCol.idx]) || 0;
    
    if (!proj || !holeid || depth === 0) continue;
    const key = `${proj}_${holeid}`;
    if (!holes[key] || holes[key].depth < depth) holes[key] = { proj, holeid, depth };
  }
  
  const projSums = {};
  for (const key in holes) {
    const { proj, depth } = holes[key];
    projSums[proj] = (projSums[proj] || 0) + depth;
  }
  
  const totalMeter = Object.values(holes).reduce((s, h) => s + h.depth, 0);
  console.log(`\n=== TOTAL ===`);
  console.log(`Total holes: ${Object.keys(holes).length}`);
  console.log(`Total meter: ${totalMeter.toFixed(2)} m`);
  for (const proj in projSums) {
    console.log(`  ${proj}: ${projSums[proj].toFixed(2)} m`);
  }
}
