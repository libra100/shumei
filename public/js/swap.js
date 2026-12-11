/**
 * Shumei Seed Swap - Minimal Personal AI Photo Seed Registration Controller (swap.js)
 *
 * 專注於個人「拍照＋AI 模型辨識登錄種子」（含即時相機預覽與摺疊式手動填寫備用）。
 */
(function () {
  'use strict';

  const Core = window.ShumeiSeedCore;
  const Tax = window.ShumeiSeedTaxonomy;

  function populateTaxonomyDropdowns() {
    if (!Tax) return;
    Tax.renderRegionSelectWithOptgroups(document.getElementById('intakeRegion'), {
      includePlaceholder: false,
      selectedValue: 'TW03'
    });
    Tax.renderFamilySelect(document.getElementById('intakeFamily'), {
      includePlaceholder: false,
      selectedValue: 'CU',
      showExamples: true
    });
    Tax.renderMethodSelect(document.getElementById('intakeMethod'), {
      selectedValue: 'S',
      includeDescription: true
    });

    const genSelect = document.getElementById('intakeGeneration');
    if (genSelect && Array.isArray(Tax.GENERATION_OPTIONS)) {
      genSelect.innerHTML = '';
      Tax.GENERATION_OPTIONS.forEach(function (g) {
        const opt = document.createElement('option');
        opt.value = String(g.value);
        opt.textContent = g.label;
        if (g.value === 3) opt.selected = true;
        genSelect.appendChild(opt);
      });
    }

    const datalist = document.getElementById('standardVarietyDatalist');
    if (datalist && Array.isArray(Tax.STANDARD_VARIETIES)) {
      datalist.innerHTML = Tax.STANDARD_VARIETIES.map(function (v) {
        return '<option value="' + Core.escapeHtml(v.name) + '">' + Core.escapeHtml(v.familyCode + ' ' + v.familyName + (v.normalizedCode ? ' ' + v.normalizedCode : '')) + '</option>';
      }).join('');
    }
  }

  function prefillActiveProvider() {
    const active = Core.getActiveUser();
    if (!active || !active.name) return;
    const nameEl = document.getElementById('intakeProviderName');
    const phoneEl = document.getElementById('intakePhone');
    const emailEl = document.getElementById('intakeEmail');
    const farmEl = document.getElementById('intakeFarm');
    const regEl = document.getElementById('intakeRegion');
    const badge = document.getElementById('intakeLockedProviderBadge');

    if (nameEl && !nameEl.value) nameEl.value = active.name;
    if (phoneEl && !phoneEl.value && active.phone) phoneEl.value = active.phone;
    if (emailEl && !emailEl.value && active.email) emailEl.value = active.email;
    if (farmEl && !farmEl.value && active.farm) farmEl.value = active.farm;
    if (regEl && active.regionCode) regEl.value = active.regionCode;
    if (badge) {
      badge.textContent = '已帶入報到姓名：' + active.name;
      badge.classList.remove('d-none');
    }
  }

  function toVaultFirestoreDoc(raw) {
    return {
      id: raw.id,
      tempId: raw.tempId || '',
      tempCode: raw.tempCode,
      seedCode: raw.seedCode || raw.tempCode,
      officialCode: raw.officialCode || '',
      seedName: raw.seedName,
      family: raw.family,
      cropFamilyCode: raw.cropFamilyCode,
      cropFamilyName: raw.cropFamilyName || '',
      variety: raw.variety || '',
      varietyCode: raw.varietyCode || '',
      scientificName: raw.scientificName || '',
      harvestDate: raw.harvestDate || '',
      generation: raw.generation,
      method: raw.method,
      packages: raw.packages,
      remainingPackages: raw.remainingPackages,
      claimedPackages: 0,
      grams: raw.grams,
      providerName: raw.providerName,
      providerId: raw.providerId || '',
      farm: raw.farm || '',
      phone: raw.phone || '',
      email: raw.email || '',
      region: raw.region,
      regionCode: raw.regionCode,
      regionName: raw.regionName,
      traits: [],
      notes: raw.notes || '',
      uid: raw.uid || '',
      status: 'pending_review',
      storageLocation: 'ST-04',
      eventSession: Core.CURRENT_EVENT_SESSION,
      source: 'swap_intake',
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt
    };
  }

  function toPublicCatalogDoc(raw) {
    return {
      id: raw.id,
      tempId: raw.tempId || '',
      tempCode: raw.tempCode,
      officialCode: raw.officialCode || '',
      seedCode: raw.seedCode || raw.tempCode,
      seedName: raw.seedName,
      family: raw.family,
      cropFamilyCode: raw.cropFamilyCode,
      cropFamilyName: raw.cropFamilyName || '',
      variety: raw.variety || '',
      varietyCode: raw.varietyCode || '',
      scientificName: raw.scientificName || '',
      harvestDate: raw.harvestDate || '',
      generation: raw.generation,
      method: raw.method,
      packages: raw.packages,
      remainingPackages: raw.packages,
      claimedPackages: 0,
      providerAlias: String(raw.providerName || '匿名農友').split(' ')[0],
      farm: raw.farm || '',
      region: raw.regionCode,
      regionCode: raw.regionCode,
      regionName: raw.regionName,
      traits: [],
      notes: raw.notes || '',
      uid: raw.uid || '',
      status: 'pending_review',
      eventSession: Core.CURRENT_EVENT_SESSION,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt
    };
  }

  document.addEventListener('DOMContentLoaded', async function () {
    Core.renderExchangeNav('exchangeTopNav', 'swap', {
      title: '秀明種子交換會',
      subtitle: '拍照登錄'
    });

    const active = Core.getActiveUser();
    if (active && active.participantId) {
      const part = await Core.getParticipantById(active.participantId);
      if (part) Core.updateNavQuotaPill(part);
    }

    // 主打功能：掛載 AI 拍照辨識登錄元件（含即時相機預覽）
    Core.mountAiPhotoUploadWidget('swapAiPhotoWidget', {
      asOfficialCode: false,
      getDefaultProvider: function () {
        return Core.getActiveUser() || {
          name: document.getElementById('intakeProviderName')?.value.trim() || '',
          phone: document.getElementById('intakePhone')?.value.trim() || '',
          regionCode: document.getElementById('intakeRegion')?.value || 'TW03'
        };
      }
    });

    populateTaxonomyDropdowns();
    prefillActiveProvider();
    window.onIntakeFamilyChange();

    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'manual') {
      const det = document.getElementById('manualIntakeDetails');
      if (det) det.open = true;
    }
  });

  window.onIntakeSeedNameChange = function () {
    if (!Tax) return;
    const name = document.getElementById('intakeSeedName')?.value.trim() || '';
    const famSelect = document.getElementById('intakeFamily');
    const varCodeEl = document.getElementById('intakeVarietyCode');
    if (name) {
      const matches = Tax.findStandardVarieties(name);
      if (matches.length > 0 && famSelect) {
        const exact = matches.find(function (v) { return v.name === name; }) || matches[0];
        if (exact && exact.familyCode) famSelect.value = exact.familyCode;
      }
    }
    const famCode = famSelect ? famSelect.value : 'CU';
    if (varCodeEl) varCodeEl.value = Tax.deriveVarietyCode(name, famCode);
    window.updateIntakeCodePreview();
  };

  window.onIntakeFamilyChange = function () {
    if (!Tax) return;
    const name = document.getElementById('intakeSeedName')?.value.trim() || '';
    const famCode = document.getElementById('intakeFamily')?.value || 'CU';
    const varCodeEl = document.getElementById('intakeVarietyCode');
    if (varCodeEl) varCodeEl.value = Tax.deriveVarietyCode(name, famCode);
    window.updateIntakeCodePreview();
  };

  window.updateIntakeCodePreview = function () {
    if (!Tax) return;
    const famCode = document.getElementById('intakeFamily')?.value || 'CU';
    const seedName = document.getElementById('intakeSeedName')?.value.trim() || '';
    const varCode = (document.getElementById('intakeVarietyCode')?.value || '').trim().toUpperCase();
    const methodCode = document.getElementById('intakeMethod')?.value || 'S';
    const regionCode = document.getElementById('intakeRegion')?.value || 'TW03';
    const harvestDate = document.getElementById('intakeHarvestDate')?.value || '2026-05';
    const nextSeq = Core.readStorage(Core.STORAGE_KEYS.TEMP_VAULT, []).length + 1;

    const code = Tax.generateOfficialCode({
      familyCode: famCode,
      varietyCode: varCode,
      varietyName: seedName,
      methodCode: methodCode,
      regionCode: regionCode,
      harvestDate: harvestDate,
      seq: nextSeq,
      isTemp: true
    });
    const parsed = Tax.parseOfficialCode(code);
    const previewEl = document.getElementById('intakeLiveCodePreview');
    const summaryEl = document.getElementById('intakeLiveCodeSummary');
    const validBadge = document.getElementById('intakeCodeValidityBadge');

    if (previewEl) previewEl.textContent = code;
    if (summaryEl) summaryEl.textContent = parsed.displaySummary || '';
    if (validBadge) {
      validBadge.textContent = parsed.valid ? '官方編碼格式正確' : (parsed.errors[0] || '請檢查編碼欄位');
      validBadge.className = 'badge ' + (parsed.valid ? 'bg-dark border border-info text-info' : 'bg-danger');
    }
  };

  window.submitSeedIntake = async function (e) {
    if (e && e.preventDefault) e.preventDefault();
    const user = await Core.ensureSignedIn();
    const currentUid = user ? user.uid : 'local_anon';

    const providerName = document.getElementById('intakeProviderName').value.trim();
    const phone = document.getElementById('intakePhone').value.trim();
    const farm = document.getElementById('intakeFarm').value.trim();
    const email = document.getElementById('intakeEmail').value.trim();
    const regionCode = document.getElementById('intakeRegion').value || 'TW03';

    const seedName = document.getElementById('intakeSeedName').value.trim();
    const familyCode = document.getElementById('intakeFamily').value || 'ZZ';
    const varietyCode = (document.getElementById('intakeVarietyCode').value || '').trim().toUpperCase() || (Tax ? Tax.deriveVarietyCode(seedName, familyCode) : 'VA');
    const variety = document.getElementById('intakeVariety').value.trim() || seedName;
    const harvestDate = document.getElementById('intakeHarvestDate').value || '2026-05';
    const generation = parseInt(document.getElementById('intakeGeneration').value, 10) || 1;
    const methodCode = document.getElementById('intakeMethod').value || 'S';
    const packages = Math.max(1, parseInt(document.getElementById('intakePackages').value, 10) || 5);
    const grams = parseInt(document.getElementById('intakeGrams').value, 10) || (packages * 5);
    const notes = document.getElementById('intakeNotes').value.trim();

    if (!seedName || !providerName) {
      Core.showToast('請填寫作物名稱與提供者姓名', 'warning');
      return;
    }

    const vaultList = Core.readStorage(Core.STORAGE_KEYS.TEMP_VAULT, []);
    const nextSeq = vaultList.length + 1;
    const famInfo = (Tax && Tax.getFamilyInfo(familyCode)) || { code: familyCode, name: familyCode, latin: 'Plantae' };
    const regionName = Core.getRegionText(regionCode, false);
    const methodName = Core.getMethodText(methodCode);
    const tempId = Tax ? Tax.generateTempReceiptId(harvestDate, nextSeq) : ('TMP-' + nextSeq);
    const tempCode = Tax
      ? Tax.generateOfficialCode({
          familyCode: familyCode,
          varietyCode: varietyCode,
          varietyName: seedName,
          methodCode: methodCode,
          regionCode: regionCode,
          harvestDate: harvestDate,
          seq: nextSeq,
          isTemp: true
        })
      : ('TEMP-SWAP-' + nextSeq);

    const nowIso = new Date().toISOString();
    const newItem = {
      id: Core.generateId('vault_item'),
      tempId: tempId,
      tempCode: tempCode,
      seedCode: tempCode,
      officialCode: '',
      seedName: seedName,
      family: famInfo.code,
      cropFamilyCode: famInfo.code,
      cropFamilyName: famInfo.name,
      variety: variety,
      varietyCode: varietyCode,
      scientificName: famInfo.latin || 'Plantae',
      harvestDate: harvestDate,
      generation: generation,
      method: methodCode,
      packages: packages,
      remainingPackages: packages,
      claimedPackages: 0,
      grams: grams,
      providerName: providerName,
      farm: farm,
      phone: phone,
      email: email,
      region: regionCode,
      regionCode: regionCode,
      regionName: regionName,
      notes: notes,
      uid: currentUid,
      status: 'pending_review',
      storageLocation: 'ST-04',
      eventSession: Core.CURRENT_EVENT_SESSION,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    Core.setActiveUser({
      uid: currentUid,
      name: providerName,
      phone: phone,
      email: email,
      farm: farm,
      regionCode: regionCode,
      regionName: regionName
    });

    const vaultDoc = toVaultFirestoreDoc(newItem);
    const publicDoc = toPublicCatalogDoc(newItem);
    const provideDoc = Object.assign({}, publicDoc, {
      documentId: newItem.id,
      provider: providerName,
      packagingNumber: tempCode,
      numberOfPackages: packages,
      cropName: seedName,
      farmingMethodCode: methodCode,
      farmingMethod: methodName,
      county: regionName,
      date: nowIso.slice(0, 10),
      isHistorical: false
    });

    vaultList.unshift(vaultDoc);
    const catList = Core.readStorage(Core.STORAGE_KEYS.PUBLIC_CATALOG, []);
    catList.unshift(publicDoc);
    const provList = Core.readStorage(Core.STORAGE_KEYS.PROVIDE, []);
    provList.unshift(provideDoc);

    Core.writeStorage(Core.STORAGE_KEYS.TEMP_VAULT, vaultList);
    Core.writeStorage(Core.STORAGE_KEYS.PUBLIC_CATALOG, catList);
    Core.writeStorage(Core.STORAGE_KEYS.PROVIDE, provList);

    if (!Core.isLocalSandbox() && Core.db) {
      Core.db.collection('seed_temp_vault').doc(newItem.id).set(vaultDoc).catch(function () {});
      Core.db.collection('seed_temp_catalog').doc(newItem.id).set(publicDoc).catch(function () {});
      Core.db.collection('SeedExchange').doc('SeedExchange').collection('Provide').doc(newItem.id).set(provideDoc).catch(function () {});
    }

    const provTotal = Core.getProviderCurrentPackages(providerName, currentUid);
    document.getElementById('successVoucherCode').textContent = tempCode;
    document.getElementById('successVoucherMeta').innerHTML =
      '<strong>' + Core.escapeHtml(seedName) + '</strong>（本批 ' + packages + ' 包，您本次累計已提供 <strong class="text-info">' + provTotal.totalPackages + ' 包 → 一換一可換 ' + provTotal.totalPackages + ' 包</strong>）。';
    Core.renderQrCode(document.getElementById('intakeQrCodeContainer'), 'SHUMEI-TMP:' + tempCode + '|' + providerName, 170);

    bootstrap.Modal.getOrCreateInstance(document.getElementById('intakeSuccessModal')).show();
    window.updateIntakeCodePreview();
    Core.showToast('🎉 已登記「' + seedName + '」(' + packages + ' 包)', 'success');
  };

  window.continueSameProviderIntake = function () {
    bootstrap.Modal.getInstance(document.getElementById('intakeSuccessModal'))?.hide();
    document.getElementById('intakeSeedName').value = '';
    document.getElementById('intakeVariety').value = '';
    document.getElementById('intakeNotes').value = '';
    window.onIntakeFamilyChange();
    document.getElementById('intakeSeedName').focus();
  };
})();
