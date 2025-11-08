import SFTPService from '@/services/SFTPService';
import { Audio } from 'expo-av';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { isImage, isPDF } from '@/utils/file-type';
import { Directory, File } from 'expo-file-system';
import { StorageAccessFramework } from 'expo-file-system/legacy';
import React, { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { Image, StyleSheet, TouchableOpacity, TouchableWithoutFeedback, View } from 'react-native';
import { ActivityIndicator, Menu, Snackbar, Text, useTheme } from 'react-native-paper';
import { MD3Colors } from 'react-native-paper/lib/typescript/types';
import Pdf from 'react-native-pdf';
import { SafeAreaView } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Feather';

const arrayBufferToBase64 = (buffer: ArrayBuffer) => {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

interface FileItem {
  filename: string;
  extension: string;
  type: 'file' | 'directory';
}

const getFileIcon = (item: FileItem, colors: MD3Colors, dark: boolean): { name: string; color: string } => {
  if (item.type === 'directory') {
    return { name: 'folder', color: dark ? '#FFD740' : '#FBC02D' };
  }

  switch (item.extension) {
    case 'pdf':
      return { name: 'file-text', color: dark ? '#EF9A9A' : '#D32F2F' };
    case 'pptx':
    case 'ppt':
      return { name: 'file', color: dark ? '#FFB74D' : '#E64A19' };
    case 'docx':
    case 'doc':
      return { name: 'file-text', color: dark ? '#FFCDD2' : '#D32F2F' };
    case 'xlsx':
    case 'xls':
      return { name: 'bar-chart', color: dark ? '#E1F5FE' : '#1976D2' };
    case 'txt':
      return { name: 'file-text', color: dark ? colors.onSurfaceVariant : colors.outline };
    case 'jpg':
    case 'jpeg':
    case 'png':
    case 'gif':
      return { name: 'image', color: dark ? '#F8BBD9' : '#C2185B' };
    case 'mp4':
    case 'avi':
    case 'mov':
    case 'mkv':
      return { name: 'video', color: dark ? '#FFCCBC' : '#FF5722' };
    case 'zip':
    case 'rar':
      return { name: 'archive', color: dark ? '#FFF3E0' : '#F57C00' };
    case 'mp3':
      return { name: 'music', color: dark ? '#C8E6C9' : '#388E3C' };
    default:
      return { name: 'file', color: dark ? '#81D4FA' : '#1E88E5' };
  }
};

const FilePreview: React.FC = () => {
  const { colors, dark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const router = useRouter();
  const { filePath, filename } = useLocalSearchParams<{ filePath: string, filename: string }>();

  const [loading, setLoading] = useState<boolean>(true);
  const [fileUri, setFileUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [snackBarVisible, setSnackBarVisible] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState('');
  const [fileType, setFileType] = useState<string>('');
  const [sound, setSound] = useState<Audio.Sound | null>(null);
  const [playing, setPlaying] = useState(false);
  const tempFileRef = useRef<File | null>(null);

  useEffect(() => {
    if (!filePath) {
      setError('No file path provided');
      setLoading(false);
      return;
    }

    const ext = filename.split('.').pop()?.toLowerCase() || '';
    setFileType(ext);

    setLoading(true);
    setError(null);

    const load = async () => {
      try {
        if(isImage(ext) || isPDF(ext) || ext === 'mp3'){
          const localPath = await SFTPService.loadFile(filePath);
          const fileUriLocal = localPath.startsWith('file://') ? localPath : `file://${localPath}`;
          const tempFile = new File(fileUriLocal);
          tempFileRef.current = tempFile;
          setFileUri(fileUriLocal);
          
          if (ext === 'mp3') {
            loadSound(fileUriLocal);
          }
        }
      }catch (error) {
        setError('Failed to load file');
        console.error('Error loading file:', error);
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [filePath]);

  useEffect(() => {
    return () => {
      if (tempFileRef.current) {
        try {
          tempFileRef.current.delete();
        } catch (err) {
          console.error('Error deleting temp file:', err);
        }
      }
    };
  }, []);

  useEffect(() => {
    return sound
      ? () => {
          sound.unloadAsync();
        }
      : undefined;
  }, [sound]);

  const loadSound = useCallback(async (uri: string) => {
    const { sound } = await Audio.Sound.createAsync(
      { uri },
      { shouldPlay: false }
    );
    setSound(sound);
  }, []);

  const playPause = async () => {
    if (!sound) return;
    if (playing) {
      await sound.pauseAsync();
      setPlaying(false);
    } else {
      await sound.playAsync();
      setPlaying(true);
    }
  };

  const toggleMenu = () => {
    setIsMenuOpen(!isMenuOpen);
  };

  const handleOutsidePress = () => {
    setIsMenuOpen(false);
  };

  const onDismissSnackBar = () => setSnackBarVisible(false);

  const save = async () => {
    try {
      if (!tempFileRef.current) {
        setSnackbarMessage('No file to save');
        setSnackBarVisible(true);
        return;
      }

      const picked = await Directory.pickDirectoryAsync();
      if (!picked) {
        setSnackbarMessage('No directory selected');
        setSnackBarVisible(true);
        return;
      }

      const arrayBuffer = await tempFileRef.current.arrayBuffer();
      const uint8Array = new Uint8Array(arrayBuffer);

      const mimeType = filename.endsWith('.jpg') || filename.endsWith('.jpeg') ? 'image/jpeg' : 'application/octet-stream';
      const fileUri = await StorageAccessFramework.createFileAsync(picked.uri, filename, mimeType);
      
      const destFile = new File(fileUri);
      await destFile.write(uint8Array);

      setSnackbarMessage('File saved successfully');
      setSnackBarVisible(true);
    } catch (error: any) {
      console.error('Error saving file:', error);
      setSnackbarMessage(`Failed to save file: ${error.message}`);
      setSnackBarVisible(true);
    }
  };
  
  const share = async () => {
    if (!fileUri) return;
    try {
      await Sharing.shareAsync(fileUri);
      setSnackbarMessage('File shared successfully');
      setSnackBarVisible(true);
    } catch (error: any) {
      console.error('Error sharing file:', error);
      setSnackbarMessage(`Failed to share file: ${error.message}`);
      setSnackBarVisible(true);
    }
    setIsMenuOpen(false);
  };

  const del = async () => {
    try {
      await SFTPService.deleteFile(filePath);
      setSnackbarMessage('File deleted from server');
      setSnackBarVisible(true);
      setTimeout(() => router.back(), 500);
    } catch (error: any) {
      console.error('Error deleting file:', error);
      setSnackbarMessage(`Failed to delete file: ${error.message}`);
      setSnackBarVisible(true);
    }
    setIsMenuOpen(false);
  };

  const renderHeader = () => (
    <View style={styles.header}>
      <TouchableOpacity
        style={styles.headerButton}
        accessibilityLabel="Go back"
        onPress={() => router.back()}
      >
        <Icon name="arrow-left" size={24} color={colors.onSurface} />
      </TouchableOpacity>
      <View style={styles.headerTitleContainer}>
        <Text 
          style={[styles.headerTitle, { color: colors.onBackground }]} 
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          {filename}
        </Text>
      </View>
      <View style={styles.headerButton}>
        <Menu
          visible={isMenuOpen}
          onDismiss={() => setIsMenuOpen(false)}
          style={{transform: [{ translateY: 28 }]}}
          anchor={
            <TouchableOpacity
              style={styles.menuButton}
              accessibilityLabel="Open menu"
              onPress={toggleMenu}
            >
              <Icon name="menu" size={24} color={colors.onSurface} />
            </TouchableOpacity>
          }
        >
          <Menu.Item onPress={save} title="Save" />
          <Menu.Item onPress={share} title="Share" />
          <Menu.Item onPress={del} title="Delete" />
        </Menu>
      </View>
    </View>
  );

  const renderContent = () => {
    if (loading) {
      return <ActivityIndicator animating={true} color={colors.primary} size="large" />;
    }
    if (error) {
      return <Text style={{ color: colors.error }}>{error}</Text>;
    }
    const ext = fileType;

    if (!fileUri) {
      const item: FileItem = { filename, extension: ext, type: 'file' };
      const { name: iconName, color: iconColor } = getFileIcon(item, colors, dark);
      return (
        <View style={styles.placeholderContainer}>
          <Icon name={iconName} size={64} color={iconColor} />
          <Text style={{ color: colors.onBackground, fontSize: 18, marginTop: 10 }}>
            {filename}
          </Text>
        </View>
      );
    }

    if (ext && ['jpg', 'jpeg', 'png', 'gif', 'bmp'].includes(ext)) {
      return (
        <Image
          source={{ uri: fileUri }}
          style={styles.image}
          resizeMode="contain"
          accessibilityLabel="Preview file"
        />
      );
    } else if (ext === 'pdf') {
      return (
        <View style={styles.pdfContainer}>
          <Pdf
            source={{ uri: fileUri, cache: true }}
            style={styles.pdf}
            horizontal={false}
            enablePaging={false}
            scrollEnabled={true}
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={true}
            onLoadComplete={(numberOfPages: any) => {
              console.log(`Number of pages: ${numberOfPages}`);
            }}
            onPageChanged={(page: any) => {
              console.log(`Current page: ${page}`);
            }}
            onError={(error: any) => {
              console.error('PDF Error:', error);
            }}
            onPressLink={(uri: any) => {
              console.log(`Link pressed: ${uri}`);
            }}
          />
        </View>
      );
    } else if (ext === 'mp3') {
      const item: FileItem = { filename, extension: ext, type: 'file' };
      const { color: musicColor } = getFileIcon(item, colors, dark);
      return (
        <View style={styles.audioContainer}>
          <Icon name="music" size={64} color={musicColor} />
          <Text style={{ color: colors.onBackground, fontSize: 18, marginTop: 10 }}>
            {filename}
          </Text>
          <TouchableOpacity style={styles.playButton} onPress={playPause}>
            <Icon name={playing ? 'pause' : 'play'} size={32} color="#fff" />
          </TouchableOpacity>
        </View>
      );
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.fullScreen}>
        {renderHeader()}
        {isMenuOpen ? (
          <TouchableWithoutFeedback onPress={handleOutsidePress}>
            <View style={styles.content}>
              {renderContent()}
            </View>
          </TouchableWithoutFeedback>
        ) : (
          <View style={styles.content}>
            {renderContent()}
          </View>
        )}
        <Snackbar
          visible={snackBarVisible}
          onDismiss={onDismissSnackBar}
          action={{
            label: 'OK',
            onPress: onDismissSnackBar,
          }}
        >
          {snackbarMessage}
        </Snackbar>
      </View>
    </SafeAreaView>
  );
};

const createStyles = (colors: MD3Colors) => {
  return StyleSheet.create({
    container: {
      flex: 1,
    },
    fullScreen: {
      flex: 1,
    },
    content: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
    },
    image: {
      width: '100%',
      height: '100%',
    },
    pdf: {
      flex: 1,
      width: '100%',
      height: '100%',
    },
    pdfContainer: {
      flex: 1,
      width: '100%',
    },
    audioContainer: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    playButton: {
      backgroundColor: colors.primary,
      width: 60,
      height: 60,
      borderRadius: 30,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 20,
    },
    placeholderContainer: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    headerButton: {
      width: 30,
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: '600',
    },
    menuButton: {
      padding: 8,
    },
    headerTitleContainer: {
      flex: 1,
      paddingHorizontal: 8,
    },
  });
};

export default FilePreview;
