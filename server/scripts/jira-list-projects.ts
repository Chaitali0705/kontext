import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

async function main() {
    const base = (process.env.JIRA_BASE_URL || '').replace(/\/$/, '');
    const email = process.env.JIRA_EMAIL || '';
    const token = process.env.JIRA_API_TOKEN || '';
    if (!base || !email || !token) {
        console.error('Missing JIRA_BASE_URL / JIRA_EMAIL / JIRA_API_TOKEN');
        process.exit(1);
    }
    const auth = Buffer.from(`${email}:${token}`).toString('base64');
    const url = `${base}/rest/api/3/project/search?maxResults=50`;
    const res = await fetch(url, { headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' } });
    console.log('HTTP', res.status);
    if (!res.ok) {
        console.error('Body:', (await res.text()).slice(0, 500));
        process.exit(1);
    }
    const data: any = await res.json();
    const projects = (data.values || []).map((p: any) => ({ key: p.key, name: p.name, id: p.id }));
    console.log('projects:', JSON.stringify(projects, null, 2));
}
main().catch((e) => { console.error('ERR:', e.message); process.exit(1); });
