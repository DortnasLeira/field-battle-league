export function canBookAsSportist(profileTypes: Iterable<string>): boolean {
  for (const type of profileTypes) {
    if (type === "player" || type === "team") return true;
  }
  return false;
}

export function canBookForTeam(teamId: string | undefined, isMember: boolean): boolean {
  return teamId === undefined || isMember;
}
