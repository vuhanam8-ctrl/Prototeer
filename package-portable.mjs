import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import { buildPortable, productionConvexUrl } from './build-portable.mjs';
import { zip } from './zip.mjs';

const root = new URL('.', import.meta.url);
const usage = `PROTOTEER

Extract the ZIP and double-click index.html to open the editor in a browser.
The local editor and simulation require no server or internet connection.

Save project stores the open board in this browser. Export creates a JSON
backup including artwork. Use Projects > Import JSON to reopen that backup.
Keep JSON copies when moving projects between computers.
`;
const { document, installer } = await buildPortable({
  convexUrl: process.env.PROTOTEER_CONVEX_URL ?? productionConvexUrl,
});
const entries = [
  ['index.html', document],
  ['OPEN-ME.txt', usage],
  ['Prototeer.Unity.zip', installer],
];

await mkdir(new URL('outputs/Prototeer-portable/', root), { recursive: true });
for (const [name, body] of entries) {
  await writeFile(new URL('outputs/Prototeer-portable/' + name, root), body);
}

const archive = zip(entries);
await writeFile(new URL('outputs/Prototeer.zip', root), archive);
await writeFile(new URL('docs/dev/Prototeer.zip', root), archive);

await mkdir(new URL('outputs/github-upload/docs/dev/', root), { recursive: true });
for (const file of ['index.html', 'analytics-admin.html', '.nojekyll', 'Prototeer.zip', 'Prototeer.Unity.zip']) {
  await copyFile(new URL('docs/dev/' + file, root), new URL('outputs/github-upload/docs/dev/' + file, root));
}
console.log('Created the portable ZIP, outputs/Prototeer-portable/, and outputs/github-upload/.');
