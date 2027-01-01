/**
 * What short texts may contain, in any language. \p{L} are letters, \p{M} accents and vowel signs
 * written as separate characters, \p{N} digits. \u200c joins or separates letters in Persian.
 */
module.exports = {
  // Anything except control characters
  PLAIN_TEXT: /^[\P{Cc}\t\n\r]+$/u,
  TAG: /^[\p{L}\p{M}\p{N}\u200c\-_]+$/u,
  PERSON_NAME: /^(?=.*\p{L})[\p{L}\p{M}\u200c\s\-'’.]+$/u
}
