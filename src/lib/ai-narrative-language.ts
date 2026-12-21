const technicalTokens = new Set(['http', 'https', 'tcp', 'udp', 'ip', 'ipv4', 'ipv6', 'dns', 'ttl', 'eof', 'bgp', 'slo', 'run', 'ms', 'sec']);

export function getAiNarrativeLanguage(request: Request, instruction: string): 'en' | 'zh-CN' {
  if (/\p{Script=Han}/u.test(instruction)) return 'zh-CN';
  const withoutAddresses = instruction.replace(/https?:\/\/[^\s]+|\b(?:[\w-]+\.)+[a-z][\w-]*/gi, '');
  const words = withoutAddresses.match(/\b[A-Za-z]{2,}\b/g) ?? [];
  if (words.some((word) => !technicalTokens.has(word.toLowerCase()))) return 'en';

  const requested = request.headers.get('Accept-Language');
  return requested === 'zh-CN' ? 'zh-CN' : 'en';
}
