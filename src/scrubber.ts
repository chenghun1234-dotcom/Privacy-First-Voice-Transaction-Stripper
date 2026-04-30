
/**
 * Deterministic PII Scrubber
 * Optimized for Edge (Cloudflare Workers)
 */

export interface ScrubberOptions {
  sensitivity: 'low' | 'medium' | 'high';
}

export interface ScrutinyResult {
  strippedText: string;
  intent: string;
  entities: Array<{ item: string; quantity: number }>;
  privacyScore: number;
  processingTimeMs: number;
}

class TrieNode {
  children: Map<string, TrieNode> = new Map();
  isEndOfWord: boolean = false;
  category: string | null = null;
}

class Trie {
  root: TrieNode = new TrieNode();

  insert(word: string, category: string) {
    let node = this.root;
    for (const char of word.toLowerCase()) {
      if (!node.children.has(char)) {
        node.children.set(char, new TrieNode());
      }
      node = node.children.get(char)!;
    }
    node.isEndOfWord = true;
    node.category = category;
  }

  // Simplified Aho-Corasick style search
  search(text: string): Array<{ start: number; end: number; category: string }> {
    const results: Array<{ start: number; end: number; category: string }> = [];
    const lowerText = text.toLowerCase();
    
    for (let i = 0; i < lowerText.length; i++) {
      let node = this.root;
      for (let j = i; j < lowerText.length; j++) {
        const char = lowerText[j];
        if (!node.children.has(char)) break;
        node = node.children.get(char)!;
        if (node.isEndOfWord) {
          results.push({ start: i, end: j + 1, category: node.category! });
        }
      }
    }
    
    // Sort and remove overlaps (prefer longer matches)
    results.sort((a, b) => (b.end - b.start) - (a.end - a.start));
    const filtered: typeof results = [];
    const used = new Set<number>();

    for (const res of results) {
      let overlap = false;
      for (let i = res.start; i < res.end; i++) {
        if (used.has(i)) {
          overlap = true;
          break;
        }
      }
      if (!overlap) {
        filtered.push(res);
        for (let i = res.start; i < res.end; i++) used.add(i);
      }
    }

    return filtered.sort((a, b) => a.start - b.start);
  }
}

export class Scrubber {
  private trie: Trie = new Trie();
  private patterns = [
    { regex: /(?:\+?1[-. ]?)?\(?\d{3}\)?[-. ]?\d{3}[-. ]?\d{4}/g, category: 'PHONE' }, 
    { regex: /\b\d{4}[-. ]?\d{4}[-. ]?\d{4}[-. ]?\d{4}\b/g, category: 'CARD' }, 
    { regex: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, category: 'EMAIL' },
    { regex: /\b\d{5}(?:-\d{4})?\b/g, category: 'ZIP' }, 
    { regex: /\b\d+\s+(?:[a-zA-Z0-9]+\s+){1,3}(?:Ave|St|Rd|Blvd|Lane|Dr|Way|Ct|Street|Road|Avenue|Drive)\b/gi, category: 'ADDRESS' }, 
  ];

  private whitelist = new Set(['milk', 'detergent', 'beer', 'pack', 'bottle', 'bottles', 'packs', 'unit', 'units', 'box', 'boxes']);
  private intents = [
    { keywords: ['order', 'buy', 'purchase', 'deliver'], intent: 'ORDER' },
    { keywords: ['cancel', 'return', 'refund'], intent: 'CANCEL' },
    { keywords: ['ask', 'question', 'when', 'how'], intent: 'INQUIRY' },
  ];

  constructor() {
    // Add common sensitive words to Trie
    const names = [
      'James', 'Mary', 'Robert', 'Patricia', 'John', 'Jennifer', 'Michael', 'Linda',
      'William', 'Elizabeth', 'David', 'Barbara', 'Richard', 'Susan', 'Joseph', 'Jessica'
    ];
    const brands = [
      'Visa', 'Mastercard', 'Amex', 'Discover', 'Chase', 'Wells Fargo', 'Bank of America',
      'PayPal', 'Apple Pay', 'Google Pay', 'Venmo'
    ];
    const locations = [
      'New York', 'Los Angeles', 'Chicago', 'Houston', 'Phoenix', 'Philadelphia', 'San Antonio',
      'San Diego', 'Dallas', 'San Jose', 'Austin', 'Jacksonville', 'Fort Worth', 'Columbus'
    ];

    names.forEach(n => this.trie.insert(n, 'NAME'));
    brands.forEach(b => this.trie.insert(b, 'PAYMENT'));
    locations.forEach(l => this.trie.insert(l, 'ADDRESS'));
  }

  addCustomKeywords(keywords: Array<{ word: string; category: string }>) {
    keywords.forEach(k => this.trie.insert(k.word, k.category));
  }

  strip(text: string, options: ScrubberOptions): ScrutinyResult {
    const startTime = performance.now();
    let resultText = text;
    const entities: Array<{ item: string; quantity: number }> = [];
    let detectedIntent = 'UNKNOWN';
    const lowerText = text.toLowerCase();

    // 1. Intent Detection (before stripping)
    for (const entry of this.intents) {
      if (entry.keywords.some(k => lowerText.includes(k))) {
        detectedIntent = entry.intent;
        break;
      }
    }

    // 2. Entity Extraction (Improved for English)
    const rawWords = text.split(/\s+/);
    const cleanWords = rawWords.map(w => w.toLowerCase().replace(/[.,!?;:]/g, ''));
    
    for (let i = 0; i < cleanWords.length; i++) {
      const word = cleanWords[i];
      if (this.whitelist.has(word)) {
        let quantity = 1;
        // Check for number before
        if (i > 0 && /^\d+$/.test(cleanWords[i - 1])) {
          quantity = parseInt(cleanWords[i - 1]);
        }
        
        // Handle "X packs of Y"
        if (['pack', 'packs', 'bottle', 'bottles', 'unit', 'units', 'box', 'boxes'].includes(word)) {
          // Look for actual item after "of"
          if (cleanWords[i + 1] === 'of' && cleanWords[i + 2] && this.whitelist.has(cleanWords[i + 2])) {
            const actualItem = cleanWords[i + 2];
            if (!entities.some(e => e.item === actualItem)) {
              entities.push({ item: actualItem, quantity });
            }
            continue; // Skip the unit itself as an entity if item found
          }
        }

        if (!entities.some(e => e.item === word)) {
          entities.push({ item: word, quantity });
        }
      }
    }

    // 3. Masking
    const replacements: Array<{ start: number; end: number; mask: string }> = [];

    // Regex matches
    for (const p of this.patterns) {
      p.regex.lastIndex = 0;
      let match;
      while ((match = p.regex.exec(text)) !== null) {
        replacements.push({ start: match.index, end: match.index + match[0].length, mask: `[${p.category}]` });
      }
    }

    // Trie matches
    const trieMatches = this.trie.search(text);
    for (const m of trieMatches) {
      replacements.push({ start: m.start, end: m.end, mask: `[${m.category}]` });
    }

    // Filter overlaps: prefer longer matches
    replacements.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
    const used = new Set<number>();
    const finalReplacements: typeof replacements = [];

    for (const r of replacements) {
      let overlap = false;
      for (let i = r.start; i < r.end; i++) {
        if (used.has(i)) {
          overlap = true;
          break;
        }
      }
      if (!overlap) {
        finalReplacements.push(r);
        for (let i = r.start; i < r.end; i++) used.add(i);
      }
    }

    // Apply replacements in reverse order
    finalReplacements.sort((a, b) => b.start - a.start);
    for (const r of finalReplacements) {
      resultText = resultText.substring(0, r.start) + r.mask + resultText.substring(r.end);
    }

    const endTime = performance.now();
    return {
      strippedText: resultText,
      intent: detectedIntent,
      entities,
      privacyScore: 100,
      processingTimeMs: Math.round(endTime - startTime),
    };
  }
}
