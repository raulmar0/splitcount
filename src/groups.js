export function selfMemberId(group) {
  if (group._selfId) return group._selfId;
  if (group._shared) return null;
  return group.members.find(member => member.id === 'you')?.id ?? group.members[0].id;
}

export function normalizeMembers(members) {
  if (members.length < 2 || members.some(member => !member.name.trim())) return null;
  const cleaned = members.map(member => ({ ...member, name: member.name.trim() }));
  if (new Set(cleaned.map(member => member.name.toLocaleLowerCase('es-MX'))).size !== cleaned.length) return null;
  return cleaned;
}
