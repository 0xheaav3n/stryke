/**
 * Hébergement « sans serveur » (Netlify, Vercel…) : pas de processus permanent, chaque requête est
 * coupée au bout de quelques secondes. Les tâches longues y sont découpées en étapes courtes.
 */
export const isServerless = () =>
  Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY || process.env.VERCEL || process.env.STRYKE_SERVERLESS);
