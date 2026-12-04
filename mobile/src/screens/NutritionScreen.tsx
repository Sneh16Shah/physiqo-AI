import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { aiApi, BodyCompConfirmItem, getLocalDateString } from '../api/ai.api';
import { bodyCompApi } from '../api/bodycomp.api';
import { nutritionApi } from '../api/nutrition.api';
import { colors } from '../theme/colors';

type SubTab = 'meals' | 'bodycomp';

export function NutritionScreen() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<SubTab>('meals');
  const today = getLocalDateString();

  // Meal estimation & logging state
  const [estimatingMeal, setEstimatingMeal] = useState(false);
  const [mealEstimate, setMealEstimate] = useState<any | null>(null);
  const [showMealModal, setShowMealModal] = useState(false);
  const [mealType, setMealType] = useState('LUNCH');
  const [mealNotes, setMealNotes] = useState('');
  const [mealCalories, setMealCalories] = useState('500');
  const [mealProtein, setMealProtein] = useState('35');
  const [mealCarbs, setMealCarbs] = useState('45');
  const [mealFat, setMealFat] = useState('15');

  // Body comp scan & manual entry state
  const [scanningBody, setScanningBody] = useState(false);
  const [pendingScan, setPendingScan] = useState<{ id: string; items: BodyCompConfirmItem[] } | null>(null);
  const [showBodyModal, setShowBodyModal] = useState(false);
  const [weight, setWeight] = useState('');
  const [bodyFatPct, setBodyFatPct] = useState('');
  const [muscleMass, setMuscleMass] = useState('');
  const [waterPct, setWaterPct] = useState('');
  const [bmr, setBmr] = useState('');

  const summaryQuery = useQuery({
    queryKey: ['dailySummary', today],
    queryFn: async () => (await nutritionApi.getDailySummary(today)).data,
  });

  const mealsQuery = useQuery({
    queryKey: ['meals', today],
    queryFn: async () => (await nutritionApi.getMeals(today)).data,
  });

  const reportsQuery = useQuery({
    queryKey: ['bodyCompReports'],
    queryFn: async () => (await bodyCompApi.getReports({ page: 0, size: 15, sort: 'reportDate,desc' })).data,
  });

  const pickImage = async (fromCamera: boolean) => {
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!perm.granted) {
      Alert.alert('Permission Required', 'Camera or photo library access is required.');
      return null;
    }

    const result = fromCamera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });

    if (result.canceled || !result.assets?.[0]) {
      return null;
    }

    const asset = result.assets[0];
    return {
      uri: asset.uri,
      name: asset.fileName || `photo_${Date.now()}.jpg`,
      type: asset.mimeType || 'image/jpeg',
    };
  };

  const handleMealPhoto = async (fromCamera: boolean) => {
    const asset = await pickImage(fromCamera);
    if (!asset) return;

    setEstimatingMeal(true);
    try {
      const data = await aiApi.estimateMealPhoto(asset);
      setMealEstimate(data);
    } catch (err: any) {
      Alert.alert('AI Estimation Failed', err?.response?.data?.message || 'Could not estimate meal.');
    } finally {
      setEstimatingMeal(false);
    }
  };

  const handleLogEstimatedMeal = async () => {
    if (!mealEstimate) return;
    try {
      const items = (mealEstimate.items || []).map((it: any) => ({
        foodName: it.name || it.foodName || 'Estimated Item',
        quantity: it.quantity || 1,
        unit: it.unit || 'serving',
        calories: it.calories || 0,
        protein: it.protein || it.protein_g || 0,
        carbs: it.carbs || it.carbs_g || 0,
        fat: it.fat || it.fat_g || 0,
      }));
      await nutritionApi.createMeal({
        mealType,
        mealDate: today,
        notes: 'Logged from AI photo estimate',
        items:
          items.length > 0
            ? items
            : [
                {
                  foodName: 'AI Estimated Meal',
                  quantity: 1,
                  unit: 'serving',
                  calories: mealEstimate.totalCalories || mealEstimate.total_calories || 0,
                  protein: mealEstimate.totalProtein || mealEstimate.total_protein_g || 0,
                  carbs: mealEstimate.totalCarbs || mealEstimate.total_carbs_g || 0,
                  fat: mealEstimate.totalFat || mealEstimate.total_fat_g || 0,
                },
              ],
      });
      setMealEstimate(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['meals', today] }),
        queryClient.invalidateQueries({ queryKey: ['dailySummary', today] }),
      ]);
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Could not save estimated meal.');
    }
  };

  const handleCreateManualMeal = async () => {
    try {
      await nutritionApi.createMeal({
        mealType,
        mealDate: today,
        notes: mealNotes.trim() || 'Manual mobile entry',
        items: [
          {
            foodName: mealNotes.trim() || mealType,
            quantity: 1,
            unit: 'serving',
            calories: parseFloat(mealCalories) || 0,
            protein: parseFloat(mealProtein) || 0,
            carbs: parseFloat(mealCarbs) || 0,
            fat: parseFloat(mealFat) || 0,
          },
        ],
      });
      setShowMealModal(false);
      setMealNotes('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['meals', today] }),
        queryClient.invalidateQueries({ queryKey: ['dailySummary', today] }),
      ]);
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Could not log meal.');
    }
  };

  const handleDeleteMeal = async (id: string) => {
    await nutritionApi.deleteMeal(id);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['meals', today] }),
      queryClient.invalidateQueries({ queryKey: ['dailySummary', today] }),
    ]);
  };

  const handleBodyScan = async (fromCamera: boolean) => {
    const asset = await pickImage(fromCamera);
    if (!asset) return;

    setScanningBody(true);
    try {
      const res = await aiApi.uploadBodyCompScan(asset, 'INBODY');
      const items: BodyCompConfirmItem[] = (res.measurements || []).map((m: any) => ({
        metricName: m.metricName,
        metricValue: Number(m.metricValue) || 0,
        metricUnit: m.metricUnit || 'kg',
        confidence: m.confidence,
      }));
      setPendingScan({ id: res.id, items });
    } catch (err: any) {
      Alert.alert('Scan Failed', err?.response?.data?.message || 'Could not extract scan metrics.');
    } finally {
      setScanningBody(false);
    }
  };

  const handleConfirmBodyScan = async () => {
    if (!pendingScan) return;
    try {
      await aiApi.confirmBodyCompScan(pendingScan.id, pendingScan.items, 'INBODY', today);
      setPendingScan(null);
      await queryClient.invalidateQueries({ queryKey: ['bodyCompReports'] });
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Could not confirm scan.');
    }
  };

  const handleCreateManualBodyComp = async () => {
    const measurements: BodyCompConfirmItem[] = [];
    if (weight.trim()) measurements.push({ metricName: 'weight', metricValue: parseFloat(weight), metricUnit: 'kg' });
    if (bodyFatPct.trim()) measurements.push({ metricName: 'body_fat_pct', metricValue: parseFloat(bodyFatPct), metricUnit: '%' });
    if (muscleMass.trim()) measurements.push({ metricName: 'skeletal_muscle_mass', metricValue: parseFloat(muscleMass), metricUnit: 'kg' });
    if (waterPct.trim()) measurements.push({ metricName: 'body_water_pct', metricValue: parseFloat(waterPct), metricUnit: '%' });
    if (bmr.trim()) measurements.push({ metricName: 'bmr', metricValue: parseFloat(bmr), metricUnit: 'kcal' });

    if (measurements.length === 0) {
      Alert.alert('Validation', 'Enter at least one metric.');
      return;
    }

    try {
      await bodyCompApi.createReport({
        reportDate: today,
        reportType: 'MANUAL',
        measurements,
      });
      setShowBodyModal(false);
      setWeight('');
      setBodyFatPct('');
      setMuscleMass('');
      setWaterPct('');
      setBmr('');
      await queryClient.invalidateQueries({ queryKey: ['bodyCompReports'] });
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'Could not save body composition report.');
    }
  };

  const handleDeleteReport = async (id: string) => {
    await bodyCompApi.deleteReport(id);
    await queryClient.invalidateQueries({ queryKey: ['bodyCompReports'] });
  };

  const summary = summaryQuery.data || {};
  const meals: any[] = Array.isArray(mealsQuery.data) ? mealsQuery.data : mealsQuery.data?.content || [];
  const reports: any[] = reportsQuery.data?.content || reportsQuery.data || [];

  return (
    <View style={styles.container}>
      <View style={styles.tabBar}>
        <Pressable
          style={[styles.tabPill, tab === 'meals' && styles.tabPillActive]}
          onPress={() => setTab('meals')}
        >
          <Text style={[styles.tabText, tab === 'meals' && styles.tabTextActive]}>Meals & AI Photo</Text>
        </Pressable>
        <Pressable
          style={[styles.tabPill, tab === 'bodycomp' && styles.tabPillActive]}
          onPress={() => setTab('bodycomp')}
        >
          <Text style={[styles.tabText, tab === 'bodycomp' && styles.tabTextActive]}>Body Comp & Scan</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {tab === 'meals' ? (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Today&apos;s Nutrition ({today})</Text>
              <Text style={styles.macroLine}>
                {Math.round(summary.totalCalories || 0)} kcal · P {Math.round(summary.totalProtein || 0)}g · C{' '}
                {Math.round(summary.totalCarbs || 0)}g · F {Math.round(summary.totalFat || 0)}g
              </Text>
            </View>

            <View style={styles.actionsRow}>
              <Pressable style={styles.primaryBtn} onPress={() => handleMealPhoto(true)} disabled={estimatingMeal}>
                <Text style={styles.primaryBtnText}>Camera Meal AI</Text>
              </Pressable>
              <Pressable style={styles.secondaryBtn} onPress={() => handleMealPhoto(false)} disabled={estimatingMeal}>
                <Text style={styles.secondaryBtnText}>Gallery AI</Text>
              </Pressable>
              <Pressable style={styles.secondaryBtn} onPress={() => setShowMealModal(true)}>
                <Text style={styles.secondaryBtnText}>+ Manual</Text>
              </Pressable>
            </View>

            {estimatingMeal ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 12 }} /> : null}

            {mealEstimate ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>AI Meal Estimate Ready</Text>
                <Text style={styles.muted}>
                  Est. {Math.round(mealEstimate.totalCalories || mealEstimate.total_calories || 0)} kcal
                </Text>
                <Pressable style={[styles.primaryBtn, { marginTop: 10 }]} onPress={handleLogEstimatedMeal}>
                  <Text style={styles.primaryBtnText}>Save Estimated Meal</Text>
                </Pressable>
              </View>
            ) : null}

            {meals.map((m) => (
              <View key={m.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <View style={styles.flex1}>
                    <Text style={styles.cardTitle}>{m.mealType || 'MEAL'}</Text>
                    <Text style={styles.muted}>{m.notes || 'Logged meal'}</Text>
                  </View>
                  <Pressable style={styles.deleteBtn} onPress={() => handleDeleteMeal(m.id)}>
                    <Text style={styles.deleteBtnText}>Delete</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </>
        ) : (
          <>
            <View style={styles.actionsRow}>
              <Pressable style={styles.primaryBtn} onPress={() => handleBodyScan(true)} disabled={scanningBody}>
                <Text style={styles.primaryBtnText}>Camera Scan</Text>
              </Pressable>
              <Pressable style={styles.secondaryBtn} onPress={() => handleBodyScan(false)} disabled={scanningBody}>
                <Text style={styles.secondaryBtnText}>Gallery Scan</Text>
              </Pressable>
              <Pressable style={styles.secondaryBtn} onPress={() => setShowBodyModal(true)}>
                <Text style={styles.secondaryBtnText}>+ Manual</Text>
              </Pressable>
            </View>

            {scanningBody ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 12 }} /> : null}

            {pendingScan ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Review Extracted Scan Metrics</Text>
                {pendingScan.items.map((item, idx) => (
                  <Text key={idx} style={styles.muted}>
                    • {item.metricName}: {item.metricValue} {item.metricUnit}
                  </Text>
                ))}
                <Pressable style={[styles.primaryBtn, { marginTop: 12 }]} onPress={handleConfirmBodyScan}>
                  <Text style={styles.primaryBtnText}>Confirm & Save Report</Text>
                </Pressable>
              </View>
            ) : null}

            {reports.map((r) => (
              <View key={r.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <View style={styles.flex1}>
                    <Text style={styles.cardTitle}>{r.reportType || 'REPORT'} · {r.reportDate}</Text>
                    {(r.measurements || []).slice(0, 4).map((m: any, idx: number) => (
                      <Text key={idx} style={styles.muted}>
                        {m.metricName}: {m.metricValue} {m.metricUnit}
                      </Text>
                    ))}
                  </View>
                  <Pressable style={styles.deleteBtn} onPress={() => handleDeleteReport(r.id)}>
                    <Text style={styles.deleteBtnText}>Delete</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </>
        )}
      </ScrollView>

      <Modal visible={showMealModal} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.cardTitle}>Log Meal</Text>
            <Text style={styles.label}>Description</Text>
            <TextInput style={styles.input} value={mealNotes} onChangeText={setMealNotes} placeholder="Chicken & Rice" placeholderTextColor={colors.textMuted} />
            <Text style={styles.label}>Type (BREAKFAST / LUNCH / DINNER / SNACK)</Text>
            <TextInput style={styles.input} value={mealType} onChangeText={setMealType} autoCapitalize="characters" />
            <View style={styles.actionsRow}>
              <View style={styles.flex1}>
                <Text style={styles.label}>Calories</Text>
                <TextInput style={styles.input} value={mealCalories} onChangeText={setMealCalories} keyboardType="numeric" />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.label}>Protein (g)</Text>
                <TextInput style={styles.input} value={mealProtein} onChangeText={setMealProtein} keyboardType="numeric" />
              </View>
            </View>
            <View style={styles.actionsRow}>
              <View style={styles.flex1}>
                <Text style={styles.label}>Carbs (g)</Text>
                <TextInput style={styles.input} value={mealCarbs} onChangeText={setMealCarbs} keyboardType="numeric" />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.label}>Fat (g)</Text>
                <TextInput style={styles.input} value={mealFat} onChangeText={setMealFat} keyboardType="numeric" />
              </View>
            </View>
            <View style={styles.actionsRow}>
              <Pressable style={styles.secondaryBtn} onPress={() => setShowMealModal(false)}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable style={styles.primaryBtn} onPress={handleCreateManualMeal}>
                <Text style={styles.primaryBtnText}>Save Meal</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={showBodyModal} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.cardTitle}>Manual Body Composition</Text>
            <Text style={styles.label}>Body Weight (kg)</Text>
            <TextInput style={styles.input} value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="74.5" placeholderTextColor={colors.textMuted} />
            <Text style={styles.label}>Body Fat (%)</Text>
            <TextInput style={styles.input} value={bodyFatPct} onChangeText={setBodyFatPct} keyboardType="decimal-pad" placeholder="16.2" placeholderTextColor={colors.textMuted} />
            <Text style={styles.label}>Skeletal Muscle Mass (kg)</Text>
            <TextInput style={styles.input} value={muscleMass} onChangeText={setMuscleMass} keyboardType="decimal-pad" placeholder="34.0" placeholderTextColor={colors.textMuted} />
            <Text style={styles.label}>Body Water (%)</Text>
            <TextInput style={styles.input} value={waterPct} onChangeText={setWaterPct} keyboardType="decimal-pad" placeholder="58.0" placeholderTextColor={colors.textMuted} />
            <Text style={styles.label}>BMR (kcal)</Text>
            <TextInput style={styles.input} value={bmr} onChangeText={setBmr} keyboardType="numeric" placeholder="1720" placeholderTextColor={colors.textMuted} />
            <View style={styles.actionsRow}>
              <Pressable style={styles.secondaryBtn} onPress={() => setShowBodyModal(false)}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable style={styles.primaryBtn} onPress={handleCreateManualBodyComp}>
                <Text style={styles.primaryBtnText}>Save Report</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
  tabBar: { flexDirection: 'row', padding: 12, gap: 8, backgroundColor: colors.surface },
  tabPill: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center', backgroundColor: colors.bg },
  tabPillActive: { backgroundColor: colors.primary },
  tabText: { color: colors.textMuted, fontWeight: '700', fontSize: 13 },
  tabTextActive: { color: '#FFFFFF' },
  content: { padding: 16 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  macroLine: { fontSize: 14, fontWeight: '700', color: colors.primary, marginTop: 6 },
  muted: { color: colors.textMuted, fontSize: 13, marginTop: 3 },
  actionsRow: { flexDirection: 'row', gap: 8, marginBottom: 14, marginTop: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  primaryBtn: {
    flex: 1,
    backgroundColor: colors.primary,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  secondaryBtn: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryBtnText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  deleteBtn: {
    backgroundColor: colors.danger,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  deleteBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  label: { color: colors.textMuted, fontSize: 12, fontWeight: '600', marginTop: 8, marginBottom: 4 },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: colors.text,
    fontSize: 14,
  },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 20 },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
