import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { loadGameData } from './src/data';
import { parseArc } from './src/data/arc';

const ARCS = join(import.meta.dirname, 'src/data/arcs');
/** Révision d'un fichier d'arc : empreinte de son contenu sur le disque. */
const revision = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16);

/**
 * Relais de la régie (serveur de dev uniquement) : liste les arcs et enregistre un arc modifié,
 * après validation complète. Rien n'est exposé en production.
 * Écritures concurrentes (CLI pendant que la régie est ouverte) : chaque arc lu porte sa révision
 * (`revision`, ignorée par parseArc) ; un PUT envoie celle qu'il a lue dans l'en-tête X-Arc-Revision
 * (« new » pour un nouvel arc) et il est refusé (409) si le fichier a changé entre-temps.
 */
function regieRelay(): Plugin {
  return {
    name: 'regie-relay',
    configureServer(server) {
      server.middlewares.use('/__regie/arcs', (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };
        try {
          if (req.method === 'GET') {
            const arcs = readdirSync(ARCS)
              .filter((f) => f.endsWith('.json'))
              .sort()
              .map((f) => {
                const text = readFileSync(join(ARCS, f), 'utf8');
                return { ...JSON.parse(text), revision: revision(text) };
              });
            return send(200, arcs);
          }
          if (req.method === 'PUT') {
            const id = (req.url ?? '').replace(/^\//, '');
            if (!/^[a-z0-9_-]+$/.test(id)) return send(400, { error: `identifiant d'arc invalide : ${id}` });
            let body = '';
            req.on('data', (chunk) => (body += chunk));
            req.on('end', () => {
              try {
                const arc = parseArc(JSON.parse(body), loadGameData());
                if (arc.id !== id) return send(400, { error: "l'identifiant ne correspond pas" });
                const file = join(ARCS, `${id}.json`);
                const expected = req.headers['x-arc-revision'];
                if (typeof expected === 'string') {
                  const current = existsSync(file) ? revision(readFileSync(file, 'utf8')) : 'new';
                  if (current !== expected) {
                    const why = expected === 'new' ? `l'arc ${id} existe déjà` : `l'arc ${id} a changé sur le disque depuis son chargement (CLI ?)`;
                    return send(409, { error: `${why} : rien n'a été écrit, la régie recharge l'arc` });
                  }
                }
                writeFileSync(file, JSON.stringify(arc, null, 2) + '\n');
                send(200, arc);
              } catch (e) {
                send(400, { error: (e as Error).message });
              }
            });
            return;
          }
          send(405, { error: 'méthode non prise en charge' });
        } catch (e) {
          send(500, { error: (e as Error).message });
        }
      });
    },
  };
}

/**
 * Rendu des vidéos depuis la régie (serveur de dev uniquement) : POST /__regie/render?arc=arc1&day=3 lance
 * « npm run render » (une journée à la fois), GET /__regie/render donne l'avancement, GET /__regie/render/zip renvoie
 * le zip de la journée une fois fini (téléchargé par le navigateur).
 */
function renderRelay(): Plugin {
  type Job = { arc: string; day: number; running: boolean; log: string[]; zip?: string; error?: string };
  let job: Job | null = null;
  return {
    name: 'render-relay',
    configureServer(server) {
      server.middlewares.use('/__regie/render', (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };
        const url = new URL(req.url ?? '/', 'http://x');
        if (req.method === 'GET' && url.pathname === '/zip') {
          if (!job?.zip || !existsSync(job.zip)) return send(404, { error: 'aucun zip prêt' });
          res.setHeader('Content-Type', 'application/zip');
          res.setHeader('Content-Length', String(statSync(job.zip).size));
          res.setHeader('Content-Disposition', `attachment; filename="${job.zip.split(/[\\/]/).at(-1)}"`);
          return void createReadStream(job.zip).pipe(res);
        }
        if (req.method === 'GET') return send(200, job ?? { running: false, log: [] });
        if (req.method !== 'POST') return send(405, { error: 'méthode non prise en charge' });
        if (job?.running) return send(409, { error: `rendu déjà en cours (${job.arc}, jour ${job.day})` });
        const arc = url.searchParams.get('arc') ?? '';
        const day = Number(url.searchParams.get('day'));
        if (!/^[a-z0-9_-]+$/.test(arc) || !Number.isInteger(day) || day < 1) return send(400, { error: 'arc ou journée invalide' });
        const current: Job = { arc, day, running: true, log: [] };
        job = current;
        const cli = join(import.meta.dirname, 'node_modules/tsx/dist/cli.mjs');
        const proc = spawn(process.execPath, [cli, join(import.meta.dirname, 'scripts/render.ts'), '--arc', arc, '--day', String(day)], { cwd: import.meta.dirname });
        const onData = (d: Buffer) => {
          for (const line of String(d).split(/\r?\n/)) {
            if (!line.trim() || line.includes('GL Driver Message')) continue;
            current.log = [...current.log, line].slice(-40);
            const done = /^Terminé : (.+\.zip)$/.exec(line.trim());
            if (done) current.zip = done[1];
          }
        };
        proc.stdout.on('data', onData);
        proc.stderr.on('data', onData);
        proc.on('close', (code) => {
          current.running = false;
          if (code !== 0) current.error = current.log.filter((l) => l.startsWith('✗')).at(-1) ?? `le rendu a échoué (code ${code})`;
        });
        send(202, current);
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [regieRelay(), renderRelay()],
  // Version des images de public/ (sprites, sols) : ajoutée à leur URL pour qu'un navigateur qui a gardé l'ancienne
  // image en cache (GitHub Pages la garde 10 min, Safari parfois plus) recharge celle du nouveau déploiement.
  define: { __ASSET_VERSION__: JSON.stringify(Date.now().toString(36)) },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    rollupOptions: { input: { main: join(import.meta.dirname, 'index.html'), regie: join(import.meta.dirname, 'regie.html'), affiche: join(import.meta.dirname, 'affiche.html') } },
  },
  worker: { format: 'es' },
  // Les fichiers d'arc écrits par la régie ne doivent pas recharger la page de régie.
  server: { watch: { ignored: ['**/src/data/arcs/**', '**/out/**', '**/publication/**'] } },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30000 },
});
