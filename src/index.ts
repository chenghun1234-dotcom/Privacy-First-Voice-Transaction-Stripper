
import { Scrubber } from './scrubber';

interface Env {
	CUSTOM_KEYWORDS: KVNamespace;
	STRIPPER_ANALYTICS: D1Database;
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);

		// CORS Headers
		const corsHeaders = {
			'Access-Control-Allow-Origin': '*',
			'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
			'Access-Control-Allow-Headers': 'Content-Type, Authorization',
		};

		if (request.method === 'OPTIONS') {
			return new Response(null, { headers: corsHeaders });
		}

		// API: POST /v1/strip
		if (request.method === 'POST' && url.pathname === '/v1/strip') {
			try {
				const body: any = await request.json();
				if (!body.text) {
					return new Response(JSON.stringify({ error: 'Text is required' }), {
						status: 400,
						headers: { ...corsHeaders, 'Content-Type': 'application/json' },
					});
				}

				const scrubber = new Scrubber();
				
				// Fetch custom keywords from KV
				const customKeywordsRaw = await env.CUSTOM_KEYWORDS.get('keywords');
				if (customKeywordsRaw) {
					const customKeywords = JSON.parse(customKeywordsRaw);
					scrubber.addCustomKeywords(customKeywords);
				}

				const result = scrubber.strip(body.text, { sensitivity: body.sensitivity || 'high' });

				// Anonymized Analytics Logging (Fire and Forget)
				ctx.waitUntil((async () => {
					try {
						const primaryEntity = result.entities[0] || { item: null, quantity: 0 };
						const maskedAddress = result.strippedText.match(/\[ADDRESS\]/g) ? '[ADDRESS_DETECTED]' : null;
						
						await env.STRIPPER_ANALYTICS.prepare(
							'INSERT INTO analytics (intent, item, quantity, masked_address) VALUES (?, ?, ?, ?)'
						).bind(result.intent, primaryEntity.item, primaryEntity.quantity, maskedAddress).run();
					} catch (e) {
						console.error('Analytics logging failed', e);
					}
				})());

				return new Response(JSON.stringify({
					stripped_text: result.strippedText,
					intent: result.intent,
					entities: result.entities,
					privacy_score: result.privacyScore,
					processing_time: `${result.processingTimeMs}ms`,
				}), {
					headers: { ...corsHeaders, 'Content-Type': 'application/json' },
				});
			} catch (err) {
				return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
					status: 400,
					headers: { ...corsHeaders, 'Content-Type': 'application/json' },
				});
			}
		}

		// API: POST /v1/config/keywords (Manage Custom Keywords)
		if (request.method === 'POST' && url.pathname === '/v1/config/keywords') {
			try {
				const body: any = await request.json();
				if (!Array.isArray(body.keywords)) {
					return new Response(JSON.stringify({ error: 'Keywords array is required' }), {
						status: 400,
						headers: { ...corsHeaders, 'Content-Type': 'application/json' },
					});
				}

				// Validate keywords format: Array<{ word: string, category: string }>
				for (const k of body.keywords) {
					if (!k.word || !k.category) {
						return new Response(JSON.stringify({ error: 'Invalid keyword format. Expected {word, category}' }), {
							status: 400,
							headers: { ...corsHeaders, 'Content-Type': 'application/json' },
						});
					}
				}

				await env.CUSTOM_KEYWORDS.put('keywords', JSON.stringify(body.keywords));

				return new Response(JSON.stringify({ success: true, message: 'Custom keywords updated' }), {
					headers: { ...corsHeaders, 'Content-Type': 'application/json' },
				});
			} catch (err) {
				return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
					status: 400,
					headers: { ...corsHeaders, 'Content-Type': 'application/json' },
				});
			}
		}

		// API: GET /v1/analytics (Summary for Dashboard)
		if (request.method === 'GET' && url.pathname === '/v1/analytics') {
			try {
				const stats = await env.STRIPPER_ANALYTICS.prepare(
					'SELECT intent, item, SUM(quantity) as total_quantity, COUNT(*) as count FROM analytics GROUP BY intent, item ORDER BY count DESC LIMIT 10'
				).all();

				return new Response(JSON.stringify(stats.results), {
					headers: { ...corsHeaders, 'Content-Type': 'application/json' },
				});
			} catch (err) {
				return new Response(JSON.stringify({ error: 'Analytics fetch failed' }), {
					status: 500,
					headers: { ...corsHeaders, 'Content-Type': 'application/json' },
				});
			}
		}

		// Landing Page / Documentation
		if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
			return new Response(getLandingPage(), {
				headers: { ...corsHeaders, 'Content-Type': 'text/html; charset=utf-8' },
			});
		}

		return new Response('Not Found', { status: 404 });
	},
};

function getLandingPage() {
	return `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Privacy-First Voice Transaction Stripper</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;600;800&family=Outfit:wght@400;700&display=swap" rel="stylesheet">
    <style>
        :root {
            --primary: #6366f1;
            --secondary: #a855f7;
            --bg: #0f172a;
            --card-bg: rgba(30, 41, 59, 0.7);
            --text: #f8fafc;
            --text-dim: #94a3b8;
            --accent: #10b981;
        }

        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }

        body {
            font-family: 'Inter', sans-serif;
            background-color: var(--bg);
            color: var(--text);
            line-height: 1.6;
            overflow-x: hidden;
        }

        .gradient-bg {
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: radial-gradient(circle at 50% 50%, #1e1b4b 0%, #0f172a 100%);
            z-index: -1;
        }

        .container {
            max-width: 1000px;
            margin: 0 auto;
            padding: 4rem 2rem;
        }

        header {
            text-align: center;
            margin-bottom: 4rem;
        }

        h1 {
            font-family: 'Outfit', sans-serif;
            font-size: 3.5rem;
            font-weight: 800;
            margin-bottom: 1rem;
            background: linear-gradient(to right, #818cf8, #c084fc);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            letter-spacing: -0.02em;
        }

        .subtitle {
            font-size: 1.2rem;
            color: var(--text-dim);
            max-width: 600px;
            margin: 0 auto;
        }

        .demo-section {
            background: var(--card-bg);
            backdrop-filter: blur(12px);
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 24px;
            padding: 3rem;
            box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
            margin-bottom: 4rem;
        }

        .input-group {
            margin-bottom: 2rem;
        }

        label {
            display: block;
            font-weight: 600;
            margin-bottom: 0.5rem;
            color: var(--text-dim);
        }

        textarea {
            width: 100%;
            background: rgba(15, 23, 42, 0.5);
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 12px;
            padding: 1rem;
            color: var(--text);
            font-size: 1.1rem;
            resize: vertical;
            min-height: 120px;
            transition: all 0.3s ease;
        }

        textarea:focus {
            outline: none;
            border-color: var(--primary);
            box-shadow: 0 0 0 4px rgba(99, 102, 241, 0.2);
        }

        .btn {
            background: linear-gradient(135deg, var(--primary), var(--secondary));
            color: white;
            border: none;
            padding: 1rem 2rem;
            font-size: 1.1rem;
            font-weight: 600;
            border-radius: 12px;
            cursor: pointer;
            transition: transform 0.2s ease, box-shadow 0.2s ease;
            width: 100%;
        }

        .btn:hover {
            transform: translateY(-2px);
            box-shadow: 0 10px 20px rgba(99, 102, 241, 0.3);
        }

        .result-area {
            margin-top: 3rem;
            display: none;
            animation: fadeIn 0.5s ease-out;
        }

        @keyframes fadeIn {
            from { opacity: 0; transform: translateY(10px); }
            to { opacity: 1; transform: translateY(0); }
        }

        .result-card {
            background: rgba(15, 23, 42, 0.3);
            border-radius: 16px;
            padding: 1.5rem;
            border: 1px solid rgba(255, 255, 255, 0.05);
        }

        .result-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 1rem;
            border-bottom: 1px solid rgba(255, 255, 255, 0.1);
            padding-bottom: 0.5rem;
        }

        .badge {
            background: var(--accent);
            color: white;
            padding: 0.25rem 0.75rem;
            border-radius: 20px;
            font-size: 0.8rem;
            font-weight: 700;
        }

        .stats {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
            gap: 1rem;
            margin-top: 1.5rem;
        }

        .stat-item {
            background: rgba(255, 255, 255, 0.03);
            padding: 1rem;
            border-radius: 12px;
            text-align: center;
        }

        .stat-label {
            font-size: 0.8rem;
            color: var(--text-dim);
            text-transform: uppercase;
            letter-spacing: 1px;
        }

        .stat-value {
            font-size: 1.2rem;
            font-weight: 700;
            color: var(--primary);
        }

        .features {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
            gap: 2rem;
        }

        .feature-card {
            background: rgba(255, 255, 255, 0.02);
            padding: 2rem;
            border-radius: 20px;
            border: 1px solid rgba(255, 255, 255, 0.05);
        }

        .feature-card h3 {
            margin-bottom: 1rem;
            color: #818cf8;
        }

        footer {
            text-align: center;
            padding: 4rem 0;
            color: var(--text-dim);
            font-size: 0.9rem;
        }

        pre {
            background: #000;
            padding: 1rem;
            border-radius: 8px;
            overflow-x: auto;
            font-size: 0.9rem;
            margin-top: 1rem;
        }

        .analytics-section {
            margin-top: 4rem;
            background: rgba(255, 255, 255, 0.03);
            border-radius: 24px;
            padding: 2rem;
            border: 1px solid rgba(255, 255, 255, 0.05);
        }

        .analytics-title {
            font-size: 1.5rem;
            margin-bottom: 1.5rem;
            color: #a855f7;
            text-align: center;
        }

        table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 1rem;
        }

        th, td {
            padding: 0.75rem;
            text-align: left;
            border-bottom: 1px solid rgba(255, 255, 255, 0.05);
        }

        th {
            color: var(--text-dim);
            font-size: 0.9rem;
            text-transform: uppercase;
        }
    </style>
</head>
<body>
    <div class="gradient-bg"></div>
    <div class="container">
        <header>
            <h1>Privacy-First Stripper</h1>
            <p class="subtitle">Deterministic PII removal at the edge. No AI risk. Zero latency. Fully compliant.</p>
        </header>

        <section class="demo-section">
            <div class="input-group">
                <label>Voice Transcript Input</label>
                <textarea id="inputText" placeholder="I am John living in New York, and I want to order 2 packs of fresh milk with my Chase card right now. My phone number is 212-555-1234."></textarea>
            </div>
            <button class="btn" id="stripBtn">Strip Sensitive Data</button>

            <div class="result-area" id="resultArea">
                <div class="result-header">
                    <h3>Stripped Result</h3>
                    <span class="badge">SECURE</span>
                </div>
                <div class="result-card">
                    <p id="outputText" style="font-size: 1.1rem; color: #fff;"></p>
                </div>
                
                <div class="stats">
                    <div class="stat-item">
                        <div class="stat-label">Intent</div>
                        <div class="stat-value" id="resIntent">-</div>
                    </div>
                    <div class="stat-item">
                        <div class="stat-label">Privacy Score</div>
                        <div class="stat-value" id="resScore">100%</div>
                    </div>
                    <div class="stat-item">
                        <div class="stat-label">Latency</div>
                        <div class="stat-value" id="resTime">0ms</div>
                    </div>
                </div>

                <div style="margin-top: 2rem;">
                    <label>JSON Response</label>
                    <pre id="jsonRes"></pre>
                </div>
            </div>
        </section>

        <section class="analytics-section">
            <h2 class="analytics-title">Anonymized Business Analytics</h2>
            <div id="analyticsTable">
                <p style="text-align: center; color: var(--text-dim);">Loading anonymized stats...</p>
            </div>
        </section>

        <div class="features" style="margin-top: 4rem;">
            <div class="feature-card">
                <h3>Zero AI Risk</h3>
                <p>We use deterministic algorithms (Regex + Trie). Your data is never used to train models. Guaranteed zero-knowledge processing.</p>
            </div>
            <div class="feature-card">
                <h3>Edge Computing</h3>
                <p>Processing happens on Cloudflare Global Network. Minimal latency for real-time order systems and voice assistants.</p>
            </div>
            <div class="feature-card">
                <h3>Compliance Ready</h3>
                <p>Exceeds GDPR and CCPA requirements for PII handling. Perfect for B2B data marketplaces and enterprise analytics.</p>
            </div>
        </div>

        <footer>
            &copy; 2026 Privacy-First Voice Transaction Stripper. Powered by Cloudflare Workers & Deterministic Wasm Logic.
        </footer>
    </div>

    <script>
        const btn = document.getElementById('stripBtn');
        const input = document.getElementById('inputText');
        const resultArea = document.getElementById('resultArea');
        
        async function fetchAnalytics() {
            try {
                const response = await fetch('/v1/analytics');
                const data = await response.json();
                const container = document.getElementById('analyticsTable');
                
                if (data.length === 0) {
                    container.innerHTML = '<p style="text-align: center; color: var(--text-dim);">No transaction data yet.</p>';
                    return;
                }

                let html = '<table><thead><tr><th>Intent</th><th>Item</th><th>Qty</th><th>Hits</th></tr></thead><tbody>';
                data.forEach(row => {
                    html += \`<tr><td>\${row.intent}</td><td>\${row.item || '-'}</td><td>\${row.total_quantity}</td><td>\${row.count}</td></tr>\`;
                });
                html += '</tbody></table>';
                container.innerHTML = html;
            } catch (err) {
                console.error('Analytics load error', err);
            }
        }

        fetchAnalytics();

        btn.addEventListener('click', async () => {
            const text = input.value.trim();
            if (!text) return;

            btn.disabled = true;
            btn.innerText = 'Processing...';

            try {
                const response = await fetch('/v1/strip', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ text, sensitivity: 'high' })
                });

                const data = await response.json();
                
                document.getElementById('outputText').innerText = data.stripped_text;
                document.getElementById('resIntent').innerText = data.intent;
                document.getElementById('resScore').innerText = data.privacy_score + '%';
                document.getElementById('resTime').innerText = data.processing_time;
                document.getElementById('jsonRes').innerText = JSON.stringify(data, null, 2);
                
                resultArea.style.display = 'block';
                fetchAnalytics();
            } catch (err) {
                alert('Error processing request');
            } finally {
                btn.disabled = false;
                btn.innerText = 'Strip Sensitive Data';
            }
        });
    </script>
</body>
</html>
	`;
}
