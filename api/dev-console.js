// Developer Console API - For AI/Developer use only
// This endpoint allows executing admin commands programmatically

export default async function handler(req, res) {
  // Only allow POST requests
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { command, apiKey } = req.body;

    // Simple API key check (in production, use proper auth)
    const DEV_API_KEY = process.env.DEV_CONSOLE_KEY || 'dev-secret-key-123';

    if (apiKey !== DEV_API_KEY) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!command) {
      return res.status(400).json({ error: 'Command is required' });
    }

    // Import Firebase admin (for backend operations)
    const { getDatabase, ref, get, set, push, remove, update } = await import('firebase-admin/database');
    const admin = (await import('firebase-admin')).default;

    // Initialize Firebase Admin if not already
    if (!admin.apps.length) {
        const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount),
            databaseURL: process.env.FIREBASE_DATABASE_URL
        });
    }

    const db = getDatabase();

    // Parse and execute command
    const cmd = command.toLowerCase();
    const result = await executeCommand(cmd, db);

    return res.status(200).json({ success: true, result });

  } catch (error) {
    console.error('Dev Console Error:', error);
    return res.status(500).json({
      error: error.message,
      details: error.stack
    });
  }
}

async function executeCommand(cmd, db) {
  // Add points to user
  const pointsMatch = cmd.match(/add\s+(\d+)\s+points?\s+to\s+(\w+)/i);
  if (pointsMatch) {
    const points = parseFloat(pointsMatch[1]);
    const username = pointsMatch[2];
    return await devAddPoints(db, username, points);
  }

  // Set balance for user
  const balanceMatch = cmd.match(/set\s+(hangout|savings|playstation)\s+for\s+(\w+)\s+to\s+(\d+)/i);
  if (balanceMatch) {
    const category = balanceMatch[1];
    const username = balanceMatch[2];
    const amount = parseFloat(balanceMatch[3]);
    return await devSetBalance(db, username, category, amount);
  }

  // Give allowance to user
  const allowanceMatch = cmd.match(/give\s+(\w+)\s+(\d+)\s+allowance/i);
  if (allowanceMatch) {
    const username = allowanceMatch[1];
    const amount = parseFloat(allowanceMatch[2]);
    return await devGiveAllowance(db, username, amount);
  }

  // Transfer money for user
  const transferMatch = cmd.match(/transfer\s+(\d+)\s+from\s+(hangout|savings)\s+to\s+(hangout|savings)\s+for\s+(\w+)/i);
  if (transferMatch) {
    const amount = parseFloat(transferMatch[1]);
    const from = transferMatch[2];
    const to = transferMatch[3];
    const username = transferMatch[4];
    return await devTransfer(db, username, from, to, amount);
  }

  // Reset week
  if (cmd.match(/reset\s+week\s+to\s+(\d)/i)) {
    const week = parseInt(cmd.match(/reset\s+week\s+to\s+(\d)/i)[1]);
    return await devResetWeek(db, week);
  }

  // Set hangout limit
  const limitMatch = cmd.match(/set\s+hangout\s+limit\s+to\s+(\d+)/i);
  if (limitMatch) {
    const limit = parseFloat(limitMatch[1]);
    return await devSetHangoutLimit(db, limit);
  }

  // Add goal
  const goalMatch = cmd.match(/add\s+goal\s+(.+)\s+with\s+target\s+(\d+)/i);
  if (goalMatch) {
    const goalName = goalMatch[1].trim();
    const target = parseFloat(goalMatch[2]);
    return await devAddGoal(db, goalName, target);
  }

  // Delete last transaction
  const deleteMatch = cmd.match(/delete\s+last\s+transaction\s+for\s+(\w+)/i);
  if (deleteMatch) {
    const username = deleteMatch[1];
    return await devDeleteLastTransaction(db, username);
  }

  return '❌ Unknown command. Available: add points, set balance, give allowance, transfer, reset week, set hangout limit, add goal, delete last transaction';
}

async function devAddPoints(db, username, points) {
  try {
    const pointsRef = ref(db, `users/${username}/rewardPoints`);
    const snapshot = await get(pointsRef);
    const currentPoints = snapshot.exists() ? snapshot.val() : 0;
    const newPoints = currentPoints + points;
    await set(pointsRef, newPoints);
    return `✅ Added ${points} points to ${username}. New total: ${newPoints}`;
  } catch (error) {
    return `❌ Failed to add points: ${error.message}`;
  }
}

async function devSetBalance(db, username, category, amount) {
  try {
    const balanceRef = ref(db, `users/${username}/balances/${category}`);
    await set(balanceRef, amount);

    const historyRef = ref(db, `users/${username}/history`);
    await push(historyRef, {
      type: 'Manual Edit',
      amount: 0,
      category: category,
      notes: `Dev Console: Set ${category} to ${amount}`,
      emoji: '🔧',
      date: new Date().toISOString()
    });

    return `✅ Set ${category} balance for ${username} to ${amount} ⃁`;
  } catch (error) {
    return `❌ Failed to set balance: ${error.message}`;
  }
}

async function devGiveAllowance(db, username, amount) {
  try {
    const balanceRef = ref(db, `users/${username}/balances/hangout`);
    const snapshot = await get(balanceRef);
    const currentBalance = snapshot.exists() ? snapshot.val() : 0;
    const newBalance = currentBalance + amount;
    await set(balanceRef, newBalance);

    const historyRef = ref(db, `users/${username}/history`);
    await push(historyRef, {
      type: 'Allowance',
      amount: amount,
      category: 'hangout',
      notes: 'Dev Console: Allowance given',
      emoji: '💰',
      date: new Date().toISOString()
    });

    return `✅ Gave ${amount} ⃁ allowance to ${username}. New balance: ${newBalance} ⃁`;
  } catch (error) {
    return `❌ Failed to give allowance: ${error.message}`;
  }
}

async function devTransfer(db, username, from, to, amount) {
  try {
    const fromRef = ref(db, `users/${username}/balances/${from}`);
    const toRef = ref(db, `users/${username}/balances/${to}`);

    const fromSnapshot = await get(fromRef);
    const currentFrom = fromSnapshot.exists() ? fromSnapshot.val() : 0;

    if (currentFrom < amount) {
      return `❌ Insufficient funds in ${from} (${currentFrom} ⃁)`;
    }

    await set(fromRef, currentFrom - amount);

    const toSnapshot = await get(toRef);
    const currentTo = toSnapshot.exists() ? toSnapshot.val() : 0;
    await set(toRef, currentTo + amount);

    const historyRef = ref(db, `users/${username}/history`);
    await push(historyRef, {
      type: 'Transfer',
      amount: -amount,
      category: from,
      notes: `Dev Console: Transferred to ${to}`,
      emoji: '🔄',
      date: new Date().toISOString()
    });

    return `✅ Transferred ${amount} ⃁ from ${from} to ${to} for ${username}`;
  } catch (error) {
    return `❌ Failed to transfer: ${error.message}`;
  }
}

async function devResetWeek(db, week) {
  try {
    if (week < 1 || week > 4) {
      return '❌ Week must be between 1 and 4';
    }
    await set(ref(db, 'financialCycle/week'), {
      mode: 'manual',
      week: week,
      startedAt: new Date().toISOString(),
      by: 'Dev Console'
    });
    return `✅ Reset week to ${week}`;
  } catch (error) {
    return `❌ Failed to reset week: ${error.message}`;
  }
}

async function devSetHangoutLimit(db, limit) {
  try {
    await set(ref(db, 'financialCycle/hangoutLimit'), limit);
    return `✅ Set hangout limit to ${limit} ⃁`;
  } catch (error) {
    return `❌ Failed to set limit: ${error.message}`;
  }
}

async function devAddGoal(db, goalName, target) {
  try {
    // This requires knowing which user to add the goal for
    // For now, return error asking for username
    return `❌ Please specify username: add goal [goal] with target [amount] for [username]`;
  } catch (error) {
    return `❌ Failed to add goal: ${error.message}`;
  }
}

async function devDeleteLastTransaction(db, username) {
  try {
    const historyRef = ref(db, `users/${username}/history`);
    const snapshot = await get(historyRef);
    if (!snapshot.exists()) {
      return '❌ No transactions found for this user';
    }

    const history = snapshot.val();
    const keys = Object.keys(history);
    if (keys.length === 0) {
      return '❌ No transactions to delete';
    }

    const lastKey = keys[keys.length - 1];
    await remove(ref(db, `users/${username}/history/${lastKey}`));

    return `✅ Deleted last transaction for ${username}`;
  } catch (error) {
    return `❌ Failed to delete transaction: ${error.message}`;
  }
}
