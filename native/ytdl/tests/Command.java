package org.rootenterprise.ytdl;

public class Command {
    public static void main(String[] args) {
        Options options = new Options(args[0], Options.Mode.valueOf(args[1]), "", "", true);
        for (String arg : options.arguments(args[2], args[3])) System.out.println(arg);
    }
}
