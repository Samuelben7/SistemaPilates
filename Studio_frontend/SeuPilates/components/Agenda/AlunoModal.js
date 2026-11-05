import React, { memo } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  Dimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { resolveFotoUrl } from '../../services/apiService';
import { STATUS_CONFIG } from './constants';
import { formatTime, getStatusColor, getSiglaStatus } from './utils';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

/**
 * Modal para exibir detalhes do aluno e permitir marcar status da aula
 */
const AlunoModal = memo(({
  visible,
  aluno,
  selectedDay,
  statusAula,
  carregandoStatus,
  salvandoStatus,
  podeEditarStatus,
  userTipo,
  theme,
  onClose,
  onStatusChange,
}) => {
  if (!aluno) return null;

  const statusOptions = [
    { key: 'finalizada', label: 'Finalizada', icon: 'F' },
    { key: 'nao_compareceu', label: 'Nao Compareceu', icon: 'N' },
    { key: 'ausencia_justificada', label: 'Ausencia Justificada', icon: 'AJ' },
    { key: 'ausencia_profissional', label: 'Ausencia Profissional', icon: 'AP' },
  ];

  const formatDate = (date) => {
    const dia = date.getDate().toString().padStart(2, '0');
    const mes = (date.getMonth() + 1).toString().padStart(2, '0');
    return `${dia}/${mes}/${date.getFullYear()}`;
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: theme.card }]}>
          {/* Header */}
          <View style={[styles.modalHeader, { borderBottomColor: theme.border }]}>
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Detalhes da Aula
            </Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Text style={[styles.closeButtonText, { color: theme.textSecondary }]}>X</Text>
            </TouchableOpacity>
          </View>

          {/* Info do Aluno */}
          <View style={styles.alunoInfo}>
            {aluno.foto_perfil_url ? (
              <Image source={{ uri: resolveFotoUrl(aluno.foto_perfil_url) }} style={styles.alunoFoto} />
            ) : (
              <View style={[styles.alunoFotoPlaceholder, { backgroundColor: theme.purple }]}>
                <Text style={styles.alunoIniciais}>
                  {aluno.first_name?.[0] || aluno.email?.[0] || '?'}
                </Text>
              </View>
            )}
            <View style={styles.alunoTexts}>
              <Text style={[styles.alunoNome, { color: theme.text }]}>
                {aluno.first_name || aluno.email?.split('@')[0] || 'Aluno'}
              </Text>
              <Text style={[styles.alunoPlano, { color: theme.purple }]}>
                {aluno.planoNome || 'Plano nao informado'}
              </Text>
            </View>
          </View>

          {/* Info da Aula */}
          <View style={[styles.aulaInfo, { backgroundColor: theme.background }]}>
            <View style={styles.aulaInfoRow}>
              <Text style={[styles.aulaInfoLabel, { color: theme.textSecondary }]}>Data:</Text>
              <Text style={[styles.aulaInfoValue, { color: theme.text }]}>
                {formatDate(selectedDay)}
              </Text>
            </View>
            <View style={styles.aulaInfoRow}>
              <Text style={[styles.aulaInfoLabel, { color: theme.textSecondary }]}>Horario:</Text>
              <Text style={[styles.aulaInfoValue, { color: theme.text }]}>
                {aluno.horario ? formatTime(aluno.horario.inicio, aluno.horario.fim) : '-'}
              </Text>
            </View>
          </View>

          {/* Status Atual */}
          <View style={styles.statusSection}>
            <Text style={[styles.statusLabel, { color: theme.textSecondary }]}>
              Status Atual:
            </Text>
            {carregandoStatus ? (
              <ActivityIndicator size="small" color={theme.primary} />
            ) : (
              <View style={[
                styles.statusBadge,
                { backgroundColor: getStatusColor(statusAula, theme) + '20' }
              ]}>
                <View style={[
                  styles.statusIcon,
                  { backgroundColor: getStatusColor(statusAula, theme) }
                ]}>
                  <Text style={styles.statusIconText}>{getSiglaStatus(statusAula)}</Text>
                </View>
                <Text style={[styles.statusText, { color: getStatusColor(statusAula, theme) }]}>
                  {STATUS_CONFIG[statusAula]?.label || 'Aguardando'}
                </Text>
              </View>
            )}
          </View>

          {/* Botoes de Status */}
          {userTipo !== 'aluno' && (
            <View style={styles.statusButtons}>
              <Text style={[styles.statusButtonsTitle, { color: theme.text }]}>
                Alterar Status:
              </Text>

              {!podeEditarStatus && statusAula !== 'aguardando' && (
                <Text style={[styles.statusWarning, { color: theme.warning }]}>
                  Esta aula ja foi registrada e nao pode ser alterada.
                </Text>
              )}

              <View style={styles.statusGrid}>
                {statusOptions.map((option) => {
                  const isSelected = statusAula === option.key;
                  const isDisabled = !podeEditarStatus && statusAula !== 'aguardando';
                  const statusColor = getStatusColor(option.key, theme);

                  return (
                    <TouchableOpacity
                      key={option.key}
                      style={[
                        styles.statusButton,
                        { borderColor: statusColor },
                        isSelected && { backgroundColor: statusColor + '20' },
                        isDisabled && styles.statusButtonDisabled,
                      ]}
                      onPress={() => !isDisabled && onStatusChange(option.key)}
                      disabled={isDisabled || salvandoStatus}
                    >
                      {salvandoStatus && isSelected ? (
                        <ActivityIndicator size="small" color={statusColor} />
                      ) : (
                        <>
                          <View style={[styles.statusButtonIcon, { backgroundColor: statusColor }]}>
                            <Text style={styles.statusButtonIconText}>{option.icon}</Text>
                          </View>
                          <Text style={[
                            styles.statusButtonLabel,
                            { color: isDisabled ? theme.textSecondary : theme.text }
                          ]}>
                            {option.label}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {/* Botao Fechar */}
          <TouchableOpacity
            style={[styles.modalCloseButton, { backgroundColor: theme.primary }]}
            onPress={onClose}
          >
            <Text style={styles.modalCloseButtonText}>Fechar</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 15,
    borderBottomWidth: 1,
    marginBottom: 15,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  closeButton: {
    padding: 8,
  },
  closeButtonText: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  alunoInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 15,
  },
  alunoFoto: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  alunoFotoPlaceholder: {
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
  },
  alunoIniciais: {
    color: '#fff',
    fontSize: 24,
    fontWeight: 'bold',
  },
  alunoTexts: {
    marginLeft: 15,
    flex: 1,
  },
  alunoNome: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  alunoPlano: {
    fontSize: 14,
    marginTop: 4,
  },
  aulaInfo: {
    padding: 15,
    borderRadius: 12,
    marginBottom: 15,
  },
  aulaInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  aulaInfoLabel: {
    fontSize: 14,
  },
  aulaInfoValue: {
    fontSize: 14,
    fontWeight: '600',
  },
  statusSection: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  statusLabel: {
    fontSize: 14,
    marginRight: 10,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  statusIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  statusIconText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: 'bold',
  },
  statusText: {
    fontSize: 14,
    fontWeight: '600',
  },
  statusButtons: {
    marginBottom: 20,
  },
  statusButtonsTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 10,
  },
  statusWarning: {
    fontSize: 12,
    marginBottom: 10,
    fontStyle: 'italic',
  },
  statusGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statusButton: {
    width: (SCREEN_WIDTH - 60) / 2 - 5,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  statusButtonDisabled: {
    opacity: 0.5,
  },
  statusButtonIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  statusButtonIconText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: 'bold',
  },
  statusButtonLabel: {
    fontSize: 12,
    fontWeight: '500',
    flex: 1,
  },
  modalCloseButton: {
    padding: 15,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalCloseButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
});

export default AlunoModal;
