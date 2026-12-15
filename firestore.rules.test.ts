/**
 * Security Rules Unit Test Specification (Dirty Dozen Adversarial Suite)
 * Run with Firebase Emulator Suite & @firebase/rules-unit-testing.
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, serverTimestamp } from 'firebase/firestore';
import fs from 'fs';

let testEnv: RulesTestEnvironment;

async function setup() {
  testEnv = await initializeTestEnvironment({
    projectId: 'aurelia-atelier-test',
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });
}

async function runDirtyDozen() {
  await setup();

  const ownerCtx = testEnv.authenticatedContext('owner_1', { email: 'owner@shop.com', email_verified: true });
  const salespersonCtx = testEnv.authenticatedContext('sales_1', { email: 'sales@shop.com', email_verified: true });
  const unverifiedCtx = testEnv.authenticatedContext('unverified_1', { email: 'u@shop.com', email_verified: false });
  const rivalCtx = testEnv.authenticatedContext('rival_1', { email: 'rival@other.com', email_verified: true });
  const anonCtx = testEnv.unauthenticatedContext();

  // Seed shop_1 & members via admin bypass
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'shops', 'shop_1'), {
      id: 'shop_1', ownerId: 'owner_1', name: 'Royal Gold', ownerName: 'Owner',
      address: 'Mumbai', phone: '9999999999', state: 'Maharashtra',
      currency: 'INR', invoicePrefix: 'RG', nextInvoiceSeq: 1,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'shops', 'shop_1', 'members', 'sales_1'), {
      uid: 'sales_1', shopId: 'shop_1', name: 'Sales', email: 'sales@shop.com',
      role: 'salesperson', status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
  });

  // 1. Unauthenticated read fails
  await assertFails(getDoc(doc(anonCtx.firestore(), 'shops', 'shop_1')));

  // 2. Unverified email write fails
  await assertFails(setDoc(doc(unverifiedCtx.firestore(), 'shops', 'shop_2'), {
    id: 'shop_2', ownerId: 'unverified_1', name: 'Fake', ownerName: 'U',
    address: 'X', phone: '12345', state: 'MH', currency: 'INR', invoicePrefix: 'F',
    nextInvoiceSeq: 1, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));

  // 3. Cross-shop customer PII read fails
  await assertFails(getDoc(doc(rivalCtx.firestore(), 'shops', 'shop_1', 'customers', 'c1')));

  // 4. Shadow field injection blocked
  await assertFails(setDoc(doc(ownerCtx.firestore(), 'shops', 'shop_1', 'products', 'p1'), {
    id: 'p1', shopId: 'shop_1', name: 'Ring', sku: 'S1', barcode: 'B1',
    category: 'gold', metalType: 'gold', purity: '22K', unit: 'gram',
    grossWeight: 5, stoneWeight: 0, netWeight: 5, quantity: 1, status: 'in_stock',
    createdBy: 'owner_1', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    isHacked: true,
  }));

  // 5. Salesperson role self-escalation blocked
  await assertFails(updateDoc(doc(salespersonCtx.firestore(), 'shops', 'shop_1', 'members', 'sales_1'), {
    role: 'owner', updatedAt: serverTimestamp(),
  }));

  // 6. Salesperson deleting invoice blocked
  await assertFails(deleteDoc(doc(salespersonCtx.firestore(), 'shops', 'shop_1', 'invoices', 'inv_1')));

  // 7. Salesperson updating metal rates blocked
  await assertFails(setDoc(doc(salespersonCtx.firestore(), 'shops', 'shop_1', 'metalRates', 'r1'), {
    id: 'r1', shopId: 'shop_1', gold24kShop: 7500, gold22kShop: 7000, gold18kShop: 5800,
    silverShop: 92, source: 'manual', updatedByUid: 'sales_1', createdAt: serverTimestamp(),
  }));

  // 8. Document ID poisoning blocked
  await assertFails(setDoc(doc(ownerCtx.firestore(), 'shops', 'shop_1', 'products', 'A'.repeat(200)), {
    id: 'A'.repeat(200),
  }));

  // 9. Client-spoofed timestamp blocked
  await assertFails(setDoc(doc(ownerCtx.firestore(), 'shops', 'shop_1', 'customers', 'c_spoof'), {
    id: 'c_spoof', shopId: 'shop_1', name: 'A', phone: '9999999999',
    totalSpending: 0, outstandingAmount: 0, advanceBalance: 0,
    createdBy: 'owner_1', createdAt: new Date(2020, 1, 1), updatedAt: serverTimestamp(),
  }));

  // 10. Audit log mutation blocked even for owner
  await assertFails(deleteDoc(doc(ownerCtx.firestore(), 'shops', 'shop_1', 'auditLogs', 'log_1')));

  // 11. Unscoped list query on another shop blocked
  await assertFails(getDocs(collection(rivalCtx.firestore(), 'shops', 'shop_1', 'invoices')));

  // 12. Owner valid customer creation succeeds
  await assertSucceeds(setDoc(doc(ownerCtx.firestore(), 'shops', 'shop_1', 'customers', 'c_valid'), {
    id: 'c_valid', shopId: 'shop_1', name: 'Ananya Sharma', phone: '9876543210',
    totalSpending: 0, outstandingAmount: 0, advanceBalance: 0,
    createdBy: 'owner_1', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }));

  await testEnv.cleanup();
}

runDirtyDozen().catch((e) => {
  console.error(e);
  process.exit(1);
});
