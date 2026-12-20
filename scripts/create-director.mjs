// Register a director's confirmed signature; they choose their password on the website.
import { createRequire } from 'node:module';

const grade = process.argv[2];
const name = process.env[`GRADE_${grade}_DIRECTOR`]?.trim();
if (!['8', '9'].includes(grade) || !name) {
  throw new Error('Set the grade and director name.');
}
const { createClient } = createRequire(new URL('../apps/teacher/package.json', import.meta.url))('@supabase/supabase-js');
const service = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } });
const { error } = await service.from('grade_directors').insert({ grade, teacher_name: name });
if (error) throw error;
console.log(`Registered the grade ${grade} director for password setup.`);
