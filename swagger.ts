import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import swaggerAutogen from 'swagger-autogen';
import { z } from 'zod';
import { modelSchemas } from './models/index.js';

// This runs from dist/, but the spec is read from (and the controllers live in) the
// project root, so resolve both from there.
const fromRoot = (file: string) => fileURLToPath(new URL(`../${file}`, import.meta.url));

const doc = {
    info: {
        title: 'bin-chicken-api',
        description: 'Swagger Spec',
    },
    host: `localhost:${process.env.PORT || 3000}`,
};

const outputFile = fromRoot('swagger-output.json');
const routesFiles = [fromRoot('controllers/projects.ts'), fromRoot('controllers/time-entries.ts')];

await swaggerAutogen(outputFile, routesFiles, doc);

// swagger-autogen treats `definitions` in the doc as example values and turns
// them into schemas of those values, so add the real ones after it has written
// the spec. They are generated from the zod schemas in models/, and routes
// refer to them with `#swagger.responses[...]` comments in controllers/.
// JSON Schema (draft 7) to the Swagger 2.0 subset: no "null" type, so nullable
// becomes x-nullable, and exclusive bounds are booleans.
const toSwagger2 = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(toSwagger2);
    if (!node || typeof node !== 'object') return node;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) out[key] = toSwagger2(value);
    // Draft 7 has numeric exclusive bounds; Swagger 2.0 uses a boolean flag next to minimum/maximum.
    for (const [bound, flag] of [['minimum', 'exclusiveMinimum'], ['maximum', 'exclusiveMaximum']] as const) {
        if (typeof out[flag] === 'number') {
            out[bound] = out[flag];
            out[flag] = true;
        }
    }
    if (Array.isArray(out.type) && out.type.includes('null')) {
        const types = out.type.filter(t => t !== 'null');
        out.type = types.length === 1 ? types[0] : types;
        out['x-nullable'] = true;
    }
    return out;
};

const spec = JSON.parse(await readFile(outputFile, 'utf8'));
spec.definitions = Object.fromEntries(
    Object.entries(modelSchemas).map(([name, schema]) => {
        const { $schema, ...jsonSchema } = z.toJSONSchema(schema, { target: 'draft-7', io: 'input' });
        return [name, toSwagger2(jsonSchema)];
    }),
);
await writeFile(outputFile, JSON.stringify(spec, null, 2) + '\n');
