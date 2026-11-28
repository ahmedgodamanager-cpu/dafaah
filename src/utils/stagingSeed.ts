import { doc, writeBatch } from 'firebase/firestore';
import { ACTIVE_FIRESTORE_DATABASE_ID, db } from '../firebase';
import { assertStagingDatabaseActive } from './stagingConfig';
import { buildStagingSeedDataset } from './stagingSeedData';
import { computeAssignedUserIds } from './assignedUsers';

export { buildStagingSeedDataset, type StagingSeedDataset, type StagingSeedUser } from './stagingSeedData';

/**
 * Populates the active Firestore database with fictional staging test data.
 * REFUSES to execute unless `activeDatabaseId` is strictly the `staging` database.
 */
export async function seedStagingDatabase(
  activeDatabaseId: string = ACTIVE_FIRESTORE_DATABASE_ID
): Promise<{ clientsCount: number; tasksCount: number; usersCount: number }> {
  assertStagingDatabaseActive(activeDatabaseId);

  const dataset = buildStagingSeedDataset(new Date().toISOString().split('T')[0]);
  const batch = writeBatch(db);
  let tasksCount = 0;

  for (const u of dataset.users) {
    batch.set(doc(db, 'users', u.uid), u, { merge: false });
  }

  for (const client of dataset.clients) {
    const { tasks, ...clientDoc } = client;
    batch.set(
      doc(db, 'clients', client.id),
      {
        ...clientDoc,
        assignedUserIds: computeAssignedUserIds(clientDoc),
        tasksMaterialized: true,
      },
      { merge: false }
    );

    for (const task of tasks) {
      batch.set(doc(db, 'clients', client.id, 'tasks', task.id), task, { merge: false });
      tasksCount++;
    }
  }

  await batch.commit();
  return {
    clientsCount: dataset.clients.length,
    tasksCount,
    usersCount: dataset.users.length,
  };
}
