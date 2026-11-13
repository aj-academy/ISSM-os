/**
 * Drop a late response when the user has already opened a different row.
 * The token from begin() must still match when the response arrives.
 */
export function createRecordRequestGate() {
  let current = 0;
  return {
    begin() {
      current += 1;
      return current;
    },
    isCurrent(token: number) {
      return token === current;
    },
  };
}
