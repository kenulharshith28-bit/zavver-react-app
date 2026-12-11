import { Ionicons } from "@expo/vector-icons";
import { Slider } from "@expo/ui/community/slider";
import { useEvent, useEventListener } from "expo";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import {
  GestureHandlerRootView,
  InterceptingGestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  VirtualGestureDetector,
} from "react-native-gesture-handler";
import Animated, { clamp, useAnimatedStyle, useSharedValue } from "react-native-reanimated";

import { colors } from "../styles/zavverTheme";

const MAX_ZOOM = 4;
const FIT = { scale: 1, x: 0, y: 0 };

function constrainPan({ scale, x, y }: typeof FIT, width: number, height: number) {
  "worklet";
  const limitX = width * (scale - 1) / 2;
  const limitY = height * (scale - 1) / 2;
  return { scale, x: clamp(x, -limitX, limitX), y: clamp(y, -limitY, limitY) };
}

export function GalleryVideo({
  uri,
  resolveUri,
}: {
  uri: string;
  resolveUri?: () => string | Promise<string>;
}) {
  const [sourceResult, setSourceResult] = useState<{
    uri: typeof uri;
    resolveUri: typeof resolveUri;
    resolvedUri: string | null;
  } | null>(null);
  const loading = sourceResult?.uri !== uri || sourceResult?.resolveUri !== resolveUri;

  useEffect(() => {
    let active = true;

    void (async () => {
      try {
        const resolvedUri = await (resolveUri?.() ?? uri);
        if (active) setSourceResult({ uri, resolveUri, resolvedUri });
      } catch {
        if (active) setSourceResult({ uri, resolveUri, resolvedUri: null });
      }
    })();

    return () => { active = false; };
  }, [resolveUri, uri]);

  if (loading) {
    return (
      <View style={styles.message}>
        <ActivityIndicator color={colors.surface} size="large" />
        <Text style={styles.hint}>Loading video...</Text>
      </View>
    );
  }

  return sourceResult.resolvedUri
    ? <GalleryVideoPlayer uri={sourceResult.resolvedUri} />
    : <UnavailableVideo />;
}

function GalleryVideoPlayer({ uri }: { uri: string }) {
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [rotation, setRotation] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const videoRef = useRef<VideoView>(null);
  const player = useVideoPlayer(uri);
  const { status } = useEvent(player, "statusChange", { status: player.status });
  useEffect(() => trackPlaybackProgress(player), [player]);
  const zoom = useSharedValue(FIT);
  const pinchFocal = useSharedValue({ x: 0, y: 0 });
  const { width, height } = viewport;
  const sideways = rotation % 180 !== 0;
  const frameWidth = sideways ? height : width;
  const frameHeight = sideways ? width : height;

  const frameStyle = useAnimatedStyle(() => {
    const { scale, x, y } = constrainPan(zoom.get(), width, height);
    return {
      transform: [
        { translateX: x },
        { translateY: y },
        { scale },
        { rotate: `${rotation}deg` },
      ],
    };
  });

  const pinch = usePinchGesture({
    onActivate: ({ focalX, focalY }) => {
      pinchFocal.set({ x: focalX - width / 2, y: focalY - height / 2 });
    },
    onUpdate: ({ focalX, focalY, scaleChange, numberOfPointers }) => {
      if (numberOfPointers !== 2) return;
      const previousFocal = pinchFocal.get();
      const nextFocal = { x: focalX - width / 2, y: focalY - height / 2 };
      const { scale, x, y } = constrainPan(zoom.get(), width, height);
      const nextScale = clamp(scale * scaleChange, 1, MAX_ZOOM);
      const ratio = nextScale / scale;

      // Keep the video point under the fingers as the pinch moves and scales.
      zoom.set(constrainPan({
        scale: nextScale,
        x: nextFocal.x - (previousFocal.x - x) * ratio,
        y: nextFocal.y - (previousFocal.y - y) * ratio,
      }, width, height));
      pinchFocal.set(nextFocal);
    },
  });
  const pan = usePanGesture({
    maxPointers: 1,
    onUpdate: ({ changeX, changeY, numberOfPointers }) => {
      const { scale, x, y } = constrainPan(zoom.get(), width, height);
      if (scale === 1 || numberOfPointers !== 1) return;
      zoom.set(constrainPan({ scale, x: x + changeX, y: y + changeY }, width, height));
    },
  });
  const gestures = useSimultaneousGestures(pinch, pan);

  function changeZoom(amount: number) {
    const { scale, x, y } = constrainPan(zoom.get(), width, height);
    const nextScale = clamp(scale + amount, 1, MAX_ZOOM);
    const ratio = nextScale / scale;
    zoom.set(constrainPan({ scale: nextScale, x: x * ratio, y: y * ratio }, width, height));
  }

  if (status === "error") return <UnavailableVideo />;

  return (
    <GestureHandlerRootView style={styles.player}>
      <InterceptingGestureDetector>
        <VirtualGestureDetector gesture={gestures} touchAction="none">
          <View
            onLayout={({ nativeEvent: { layout } }) => {
              setViewport({ width: layout.width, height: layout.height });
            }}
            style={styles.viewport}
          >
            <Animated.View
              pointerEvents={fullscreen ? "auto" : "none"}
              style={[
                styles.frame,
                {
                  width: frameWidth,
                  height: frameHeight,
                  left: (width - frameWidth) / 2,
                  top: (height - frameHeight) / 2,
                },
                frameStyle,
              ]}
            >
              <VideoView
                ref={videoRef}
                contentFit="contain"
                fullscreenOptions={{ enable: true }}
                nativeControls={fullscreen}
                onFullscreenEnter={() => setFullscreen(true)}
                onFullscreenExit={() => setFullscreen(false)}
                player={player}
                playsInline
                style={styles.video}
                surfaceType="textureView"
              />
            </Animated.View>
          </View>
        </VirtualGestureDetector>
      </InterceptingGestureDetector>
      <View style={styles.viewControls}>
        <VideoButton
          caption="Rotate"
          icon="refresh-outline"
          label="Rotate video clockwise 90 degrees"
          onPress={() => {
            const { scale } = zoom.get();
            zoom.set({ ...FIT, scale });
            setRotation((previous) => (previous + 90) % 360);
          }}
        />
        <VideoButton icon="remove-outline" label="Zoom out" onPress={() => changeZoom(-0.5)} />
        <VideoButton icon="add-outline" label="Zoom in" onPress={() => changeZoom(0.5)} />
        <VideoButton
          caption="Reset"
          icon="scan-outline"
          label="Reset zoom and rotation"
          onPress={() => {
            zoom.set(FIT);
            setRotation(0);
          }}
        />
      </View>
      <PlaybackControls
        player={player}
        onFullscreen={() => {
          void videoRef.current?.enterFullscreen().catch(() => setFullscreen(false));
        }}
      />
    </GestureHandlerRootView>
  );
}

function UnavailableVideo() {
  return (
    <View style={styles.message}>
      <Ionicons color={colors.surface} name="alert-circle-outline" size={36} />
      <Text style={styles.errorTitle}>Video unavailable</Text>
      <Text style={styles.hint}>This video could not be loaded. Please try again.</Text>
    </View>
  );
}

function PlaybackControls({
  player,
  onFullscreen,
}: {
  player: VideoPlayer;
  onFullscreen: () => void;
}) {
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const { muted } = useEvent(player, "mutedChange", { muted: player.muted });
  const [{ currentTime, duration }, setProgress] = useState({ currentTime: 0, duration: 0 });
  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    const playerDuration = player.duration;
    const duration = Number.isFinite(playerDuration) ? playerDuration : 0;
    setProgress((previous) =>
      previous.currentTime === currentTime && previous.duration === duration
        ? previous
        : { currentTime, duration }
    );
  });
  const seekable = duration > 0;
  const position = seekable ? clamp(currentTime, 0, duration) : 0;

  return (
    <View style={styles.playbackControls}>
      <VideoButton
        icon={isPlaying ? "pause" : "play"}
        label={isPlaying ? "Pause video" : "Play video"}
        onPress={() => {
          if (player.playing) {
            player.pause();
          } else if (seekable && player.currentTime >= duration) {
            player.replay();
          } else {
            player.play();
          }
        }}
      />
      <Slider
        accessibilityLabel="Video playback position"
        disabled={!seekable}
        maximumValue={seekable ? duration : 1}
        minimumTrackTintColor={colors.teal}
        onValueChange={(time) => {
          seekTo(player, time);
          setProgress({ currentTime: time, duration });
        }}
        style={styles.timeline}
        value={position}
      />
      <Text style={styles.time}>
        {formatTime(position)} / {seekable ? formatTime(duration) : "–:––"}
      </Text>
      <VideoButton
        icon={muted ? "volume-mute-outline" : "volume-high-outline"}
        label={muted ? "Unmute video" : "Mute video"}
        onPress={() => toggleMute(player)}
      />
      {Platform.OS !== "web" ? (
        <VideoButton icon="expand-outline" label="Enter fullscreen" onPress={onFullscreen} />
      ) : null}
    </View>
  );
}

function seekTo(player: VideoPlayer, time: number) {
  player.currentTime = time;
}

function trackPlaybackProgress(player: VideoPlayer) {
  player.timeUpdateEventInterval = 0.25;
  return () => {
    player.timeUpdateEventInterval = 0;
    player.pause();
  };
}

function toggleMute(player: VideoPlayer) {
  player.muted = !player.muted;
}

function formatTime(seconds: number) {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function VideoButton({
  caption,
  icon,
  label,
  onPress,
}: {
  caption?: string;
  icon: ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.button, caption && styles.captionedButton, pressed && styles.pressed]}
    >
      <Ionicons color={colors.surface} name={icon} size={21} />
      {caption ? <Text style={styles.caption}>{caption}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  player: { width: "100%", height: "100%" },
  viewport: { flex: 1, overflow: "hidden" },
  frame: { position: "absolute" },
  video: { width: "100%", height: "100%" },
  viewControls: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 4,
    backgroundColor: "rgba(5,10,25,0.5)",
  },
  playbackControls: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 4,
    backgroundColor: "rgba(5,10,25,0.75)",
  },
  button: {
    minWidth: 44,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderRadius: 8,
  },
  captionedButton: { paddingHorizontal: 8 },
  caption: { color: colors.surface, fontSize: 12, fontWeight: "700" },
  pressed: { backgroundColor: "rgba(255,255,255,0.14)" },
  timeline: { flex: 1, minWidth: 0 },
  time: {
    color: colors.surface,
    fontSize: 11,
    fontVariant: ["tabular-nums"],
    marginLeft: 6,
  },
  message: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 24,
    backgroundColor: "#0b1334",
  },
  errorTitle: { color: colors.surface, fontSize: 16, fontWeight: "900" },
  hint: { color: "rgba(255,255,255,0.68)", fontSize: 11, fontWeight: "700", textAlign: "center" },
});
