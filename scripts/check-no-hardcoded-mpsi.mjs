import { readFileSync } from 'node:fs';

const SHARED_FILES = [
  'src/lib/cours/kholle.ts',
  'src/lib/cours/repair.ts',
  'src/lib/cours/transcribe.ts',
  'src/ui/KhollesTd.tsx',
  'src/ui/ProgramAndRefsPanel.tsx',
  'src/ui/Cours.tsx',
  'src/ui/Generate.tsx',
];

const FORBIDDEN = [
  { name: 'CPGE MPSI en dur', re: /CPGE MPSI/g },
  { name: 'BO MPSI en dur', re: /BO MPSI/g },
  { name: "niveau === 'mpsi' en dur", re: /niveau\s*===\s*'mpsi'/g },
  { name: "niveau: 'mpsi' en dur", re: /niveau\s*:\s*'mpsi'/g },
];

const violations = [];
for (const file of SHARED_FILES) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const rule of FORBIDDEN) {
      rule.re.lastIndex = 0;
      if (rule.re.test(line)) {
        violations.push(`${file}:${idx + 1} [${rule.name}] ${line.trim()}`);
      }
    }
  });
}

if (violations.length > 0) {
  console.error('Garde-fou multi-filières échoué (références MPSI codées en dur) :\n' + violations.join('\n'));
  process.exit(1);
}

console.log(`check:mpsi OK (${SHARED_FILES.length} fichiers partagés vérifiés).`);
