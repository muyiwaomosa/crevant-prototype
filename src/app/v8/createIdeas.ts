/** Your path's ways to stay connected: each opens Create with a line to start from (?idea=). Nothing is written for them. */
export const CREATE_IDEAS = {
  question: { label: 'Ask a question', line: 'Ask your people something you really want to know. Short questions get more answers.' },
  welcome: { label: 'Welcome new followers', line: 'Say hello to the people who just joined you, and tell them what you post about.' },
  next: { label: 'Share what’s coming', line: 'Tell people what you’re making next and when, so they know to come back.' },
} as const
export type CreateIdeaKey = keyof typeof CREATE_IDEAS
export const createIdea = (key: string | null) => (key !== null && Object.hasOwn(CREATE_IDEAS, key) ? CREATE_IDEAS[key as CreateIdeaKey] : null)
