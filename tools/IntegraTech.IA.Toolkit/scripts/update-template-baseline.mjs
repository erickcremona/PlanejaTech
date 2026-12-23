// Model-maintainer operation. Never run automatically during onboarding/adoption.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expectedFiles, repoRoot, validateInstalled } from './lib/installer.mjs';
import { baselineHash } from './lib/project-adoption.mjs';
import { contained } from './lib/paths.mjs';

export function templateBaseline({ write = false } = {}) {
  const identity = JSON.parse(readFileSync(join(repoRoot, 'project.json'), 'utf8'));
  if (!identity.is_model) throw new Error('Somente manutenção explícita do modelo.');
  const relativePath = `tools/${identity.name}.IA.Toolkit/fabrica/template-baseline.json`;
  const path = contained(repoRoot, relativePath);
  const previous = JSON.parse(readFileSync(path, 'utf8'));
  const manifest = JSON.parse(readFileSync(contained(repoRoot, `tools/${identity.name}.IA.Toolkit/fabrica/project-template.json`), 'utf8'));
  // The published model contains all native adapters even when its default
  // provider selection is 'both'. Never register drift as canonical ownership.
  const adapterIssues=validateInstalled(repoRoot,'all');
  if(adapterIssues.length)throw new Error('Adaptadores canônicos inconsistentes; preserve personalizações e sincronize o modelo antes da baseline: '+adapterIssues.slice(0,10).join('; '));
  const selected = new Set([...manifest.files, ...expectedFiles('all').keys()]);
  const files = {};
  for (const file of [...selected].sort()) if (file !== relativePath) files[file] = baselineHash(readFileSync(contained(repoRoot, file)));
  const same = JSON.stringify(previous.files) === JSON.stringify(files);
  if (write) {
    writeFileSync(path, JSON.stringify({ version: 1, canonical_repository: previous.canonical_repository, files }, null, 2) + '\n');
  }
  return { status: write ? 'updated' : same ? 'valid' : 'stale', controlled_files: Object.keys(files).length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 1 || args[0] !== '--write')) throw new Error('Use sem argumentos para verificar ou --write para atualizar após revisão.');
    const result = templateBaseline({ write: args[0] === '--write' });
    console.log(JSON.stringify(result));
    if (result.status === 'stale') process.exitCode = 2;
  } catch (error) { console.error(error.message); process.exitCode = 2; }
}
