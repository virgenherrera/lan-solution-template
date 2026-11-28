// Probe: which decorator flavour does Bun apply? Legacy passes (target, key, descriptor).
function probe(...args: unknown[]): void {
  console.log(`decorator args=${args.length} kinds=${args.map((a) => typeof a).join(',')}`);
}
class A {
  @probe
  m(): void {}
}
void A;
