export class VectorAlreadyExistsError extends Error {
  constructor(readonly id: number) {
    super(`vector ${id} already exists`);
  }
}

export class VectorDimensionError extends Error {
  constructor(
    readonly subject: 'embedding' | 'q',
    readonly dimensions: number,
  ) {
    super(`${subject} must have ${dimensions} numbers`);
  }
}
