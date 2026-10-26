const fs = require('fs');
const path = require('path');

const rawDir = 'C:\\magang\\dashboard\\raw';
const files = [
  'Data Compiled Bx_BEI_2026_Project.csv',
  'Select Ni Compiled Database_PML_KNT_MAR_061026.csv'
];

console.log('=== TOTAL METERAGE PER FILE RAW ===\n');

for (const file of files) {
  const filePath = path.join(rawDir, file);
  if (!fs.existsSync(filePath)) {
    console.log(`${file}: FILE NOT FOUND`);
    continue;
  }
  
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/).filter(l => l.trim());
  const header = lines[0].split(',').map(h => h.replace(/"/g, ''));
  
  const projectIdx = header.findIndex(h => h === 'PROJECT');
  const holeidIdx = header.findIndex(h => h === 'HOLEID');
  const depthIdx = header.findIndex(h => h === 'END_DEPTH' || h === 'Total_Depth');
  
  if (projectIdx === -1 || holeidIdx === -1 || depthIdx === -1) {
    console.log(`${file}: kolom PROJECT/HOLEID/DEPTH tidak ditemukan`);
    continue;
  }
  
  const holes = {};
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    if (cols.length < Math.max(projectIdx, holeidIdx, depthIdx) + 1) continue;
    
    const proj = cols[projectIdx].replace(/"/g, '').trim();
    const holeid = cols[holeidIdx].replace(/"/g, '').trim();
    const depth = parseFloat(cols[depthIdx]) || 0;
    
    if (!proj || !holeid || depth === 0) continue;
    
    const key = `${proj}_${holeid}`;
    if (!holes[key] || holes[key].depth < depth) {
      holes[key] = { proj, holeid, depth };
    }
  }
  
  const projSums = {};
  for (const key in holes) {
    const { proj, depth } = holes[key];
    projSums[proj] = (projSums[proj] || 0) + depth;
  }
  
  const totalHoles = Object.keys(holes).length;
  const totalMeter = Object.values(holes).reduce((s, h) => s + h.depth, 0);
  
  console.log(`${file}:`);
  console.log(`  Total holes: ${totalHoles}`);
  console.log(`  Total meter: ${totalMeter.toFixed(2)} m`);
  console.log(`  Breakdown per proyek:`);
  for (const proj in projSums) {
    console.log(`    ${proj}: ${projSums[proj].toFixed(2)} m`);
  }
  console.log('');
}
