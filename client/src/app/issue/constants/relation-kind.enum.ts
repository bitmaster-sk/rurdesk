/** What the other task is to the open one. */
export enum RelationKind {
    Parent = 'parent',
    Child = 'child',
    ScheduledBy = 'scheduled_by',
    Schedules = 'schedules',
    Duplicates = 'duplicates',
    RelatesTo = 'relates_to'
}
